using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Hangfire;
using Kavita.API.Database;
using Kavita.API.Services;
using Kavita.API.Services.SignalR;
using Kavita.Common;
using Kavita.Common.Extensions;
using Kavita.Database;
using Kavita.Models.DTOs.SignalR;
using Kavita.Models.DTOs.Speech;
using Kavita.Models.Entities;
using Kavita.Models.Entities.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Kavita.Services.Speech;
#nullable enable

public sealed class SpeechService(DataContext context, IUnitOfWork unitOfWork, ICacheService cacheService,
    IDirectoryService directoryService, IEventHub eventHub, SpeechClient speechClient, SpeechCache speechCache,
    ILogger<SpeechService> logger) : ISpeechService
{
    /// <summary>
    /// The books that are being made or wait for it
    /// </summary>
    private static readonly ConcurrentDictionary<Narration, CancellationTokenSource> Generating = new();
    /// <summary>
    /// The books of a provider take turns, so its concurrency holds for all of them together
    /// </summary>
    private static readonly ConcurrentDictionary<int, SemaphoreSlim> ProviderTurns = new();

    private string AudioDirectory => Path.Join(directoryService.ConfigDirectory, "audio");

    public async Task<SpeechSettingsDto> GetSettingsAsync(CancellationToken ct = default)
    {
        var settings = await LoadSettingsAsync(ct);

        return settings with { Providers = settings.Providers.Select(p => p with { ApiKey = Mask(p.ApiKey) }).ToList() };
    }

    public async Task UpdateSettingsAsync(SpeechSettingsDto dto, CancellationToken ct = default)
    {
        var current = await LoadSettingsAsync(ct);
        var lastId = current.Providers.Concat(dto.Providers).Select(p => p.Id).DefaultIfEmpty().Max();
        var updated = dto with
        {
            Providers = dto.Providers.Select(p => Restore(p, current) with { Id = p.Id > 0 ? p.Id : ++lastId }).ToList(),
        };

        await unitOfWork.SettingsRepository.UpdateSettingAsync(ServerSettingKey.Speech, JsonSerializer.Serialize(updated), ct);

        // Nobody would get to hear the rest
        foreach (var narration in Generating.Keys.Where(n => !IsUsed(updated, n)))
        {
            StopBook(narration);
        }
    }

    public async Task<SpeechOptionsDto> GetOptionsAsync(CancellationToken ct = default)
    {
        var settings = await LoadSettingsAsync(ct);

        var groups = GetSpeakers(settings).GroupBy(s => (s.Provider, s.Model), (key, speakers) =>
            new SpeechVoiceGroupDto(key.Provider.Name, key.Model, speakers.Select(s => s.Voice with { Id = s.Id }).ToList()));

        return new SpeechOptionsDto(groups.ToList(), settings.Prefetch);
    }

    public async Task<IReadOnlyList<string>> GetModelsAsync(SpeechProviderDto dto, CancellationToken ct = default)
    {
        try
        {
            return await speechClient.GetModelsAsync(Restore(dto, await LoadSettingsAsync(ct)), ct);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(ex, "The speech service did not list its models");

            return [];
        }
    }

    public async Task<Stream> PreviewAsync(SpeechPreviewDto dto, CancellationToken ct = default)
    {
        return await speechClient.SynthesizeAsync(GetSpeaker(await LoadSettingsAsync(ct), dto.Voice), dto.Text, ct);
    }

    public async Task<IReadOnlyList<PassageDto>> GetPassagesAsync(int chapterId, int page, CancellationToken ct = default)
    {
        return await ReadAsync(await LoadSettingsAsync(ct), await GetChapterAsync(chapterId, ct), [page], ct);
    }

    public async Task<Stream> OpenAudioAsync(int chapterId, int page, int index, string voice, CancellationToken ct = default)
    {
        var settings = await LoadSettingsAsync(ct);
        var speaker = GetSpeaker(settings, voice);
        var passages = await ReadAsync(settings, await GetChapterAsync(chapterId, ct), [page], ct);
        if (index < 0 || index >= passages.Count) throw new KavitaNotFoundException();

        return await OpenAudioAsync(speaker, new Narration(chapterId, speaker), passages[index], false, ct);
    }

    public async Task<SpeechBookDto> GetBookAsync(int chapterId, string voice, CancellationToken ct = default)
    {
        var settings = await LoadSettingsAsync(ct);
        var narration = new Narration(chapterId, GetSpeaker(settings, voice));
        var chapter = await GetChapterAsync(chapterId, ct);
        var passages = await ReadAsync(settings, chapter, Enumerable.Range(0, chapter.Pages), ct);
        var missing = GetMissing(narration, passages);

        return new SpeechBookDto($"{narration}", passages.Count - missing.Count, passages.Count, missing.Sum(p => p.Text.Length),
            GetFiles(narration).Sum(f => f.Length), Generating.ContainsKey(narration));
    }

    public async Task StartBookAsync(int userId, int chapterId, string voice, CancellationToken ct = default)
    {
        var narration = new Narration(chapterId, GetSpeaker(await LoadSettingsAsync(ct), voice));
        if (!Generating.TryAdd(narration, new CancellationTokenSource())) return;

        BackgroundJob.Enqueue<ISpeechService>(s => s.GenerateBookAsync(userId, chapterId, voice, CancellationToken.None));
    }

    public void StopBook(string id)
    {
        foreach (var narration in Generating.Keys.Where(n => $"{n}" == id))
        {
            StopBook(narration);
        }
    }

    public async Task GenerateBookAsync(int userId, int chapterId, string voice, CancellationToken ct = default)
    {
        var settings = await LoadSettingsAsync(ct);
        // Gone if the settings changed before it was its turn
        if (GetSpeakers(settings).Find(s => s.Id == voice) is not { } speaker) return;

        var narration = new Narration(chapterId, speaker);
        if (!Generating.TryGetValue(narration, out var generation)) return;

        using var stop = CancellationTokenSource.CreateLinkedTokenSource(ct, generation.Token);
        var title = string.Empty;
        var total = 0;
        var ready = 0;

        try
        {
            var chapter = await GetChapterAsync(chapterId, stop.Token);
            title = Path.GetFileNameWithoutExtension(chapter.Files.First().FilePath);

            var passages = await ReadAsync(settings, chapter, Enumerable.Range(0, chapter.Pages), stop.Token);
            var missing = GetMissing(narration, passages);
            total = passages.Count;
            ready = total - missing.Count;
            await ReportAsync(ProgressEventType.Started);

            var turn = ProviderTurns.GetOrAdd(speaker.Provider.Id, _ => new SemaphoreSlim(1, 1));
            await turn.WaitAsync(stop.Token);
            try
            {
                var options = new ParallelOptions { MaxDegreeOfParallelism = speaker.Provider.Concurrency, CancellationToken = stop.Token };
                await Parallel.ForEachAsync(missing, options, async (passage, token) =>
                {
                    await using var audio = await OpenAudioAsync(speaker, narration, passage, true, token);
                    Interlocked.Increment(ref ready);
                    await ReportAsync(ProgressEventType.Updated);
                });
            }
            finally
            {
                turn.Release();
            }
        }
        catch (OperationCanceledException) when (stop.IsCancellationRequested)
        {
            // What is done stays, the next start goes on from there
        }
        catch (Exception ex)
        {
            await eventHub.SendMessageToAsync(MessageFactory.Error, MessageFactory.ErrorEvent(title, ex.Message), userId, CancellationToken.None);
            throw;
        }
        finally
        {
            Generating.TryRemove(KeyValuePair.Create(narration, generation));
            await ReportAsync(ProgressEventType.Ended);
        }

        Task ReportAsync(string eventType) => eventHub.SendMessageToAsync(MessageFactory.NotificationProgress, new SignalRMessageDto
        {
            Name = "SpeechProgress",
            Priority = MessageEventPriority.Activity,
            Title = title,
            SubTitle = $"{ready} / {total}",
            EventType = eventType,
            Progress = ProgressType.Determinate,
            CorrelationId = $"speech-{narration}",
            Body = new { Id = $"{narration}", Ready = ready, Progress = (float) ready / Math.Max(total, 1) },
        }, userId, CancellationToken.None);
    }

    public async Task<IList<SpeechCacheDto>> GetCacheAsync(CancellationToken ct = default)
    {
        var settings = await LoadSettingsAsync(ct);
        var voices = GetSpeakers(settings).Select(s => s.Voice).DistinctBy(v => v.Id).ToDictionary(v => v.Id, v => v.Name);
        var narrations = GetNarrations();
        var chapterIds = narrations.Select(n => n.ChapterId).Distinct();
        var books = await context.Chapter
            .Where(c => chapterIds.Contains(c.Id))
            .Select(c => new
            {
                c.Id,
                c.Volume.SeriesId,
                c.Volume.Series.LibraryId,
                c.Volume.Series.Name,
                FilePath = c.Files.OrderBy(f => f.Id).Select(f => f.FilePath).First(),
            })
            .ToDictionaryAsync(b => b.Id, b => new SpeechCacheBookDto(b.SeriesId, b.LibraryId, b.Name, Path.GetFileName(b.FilePath)), ct);

        return narrations.Select(narration =>
        {
            var files = GetFiles(narration);
            var book = books.GetValueOrDefault(narration.ChapterId);

            return new SpeechCacheDto($"{narration}", book, narration.Model, voices.GetValueOrDefault(narration.Voice, narration.Voice),
                files.Length, files.Sum(f => f.Length), files.Select(f => f.LastWriteTimeUtc).DefaultIfEmpty().Max(),
                book != null && IsUsed(settings, narration), Generating.ContainsKey(narration));
        }).Where(c => c.Passages > 0 || c.IsGenerating).OrderByDescending(c => c.IsGenerating).ThenByDescending(c => c.Bytes).ToList();
    }

    public void DeleteAudio(IEnumerable<string> ids)
    {
        // Only what is there, an id is a path
        foreach (var narration in GetNarrations().IntersectBy(ids, n => $"{n}"))
        {
            StopBook(narration);
            directoryService.ClearAndDeleteDirectory(GetDirectory(narration));
        }
    }

    private static void StopBook(Narration narration)
    {
        if (Generating.TryRemove(narration, out var generation)) generation.Cancel();
    }

    private async Task<SpeechSettingsDto> LoadSettingsAsync(CancellationToken ct)
    {
        var setting = await unitOfWork.SettingsRepository.GetSettingAsync(ServerSettingKey.Speech, ct);

        return JsonSerializer.Deserialize<SpeechSettingsDto>(setting.Value)!;
    }

    /// <summary>
    /// As it is saved: tidied up, and with the key where the client only knows its mask
    /// </summary>
    private static SpeechProviderDto Restore(SpeechProviderDto dto, SpeechSettingsDto settings)
    {
        var savedKey = settings.Providers.FirstOrDefault(p => p.Id == dto.Id)?.ApiKey ?? string.Empty;

        return dto with
        {
            Name = dto.Name.Trim(),
            BaseUrl = dto.BaseUrl.Trim().TrimEnd('/'),
            ApiKey = dto.ApiKey == Mask(savedKey) ? savedKey : dto.ApiKey.Trim(),
            Models = Tidy(dto.Models),
            Voices = Tidy(dto.Voices),
            Instructions = dto.Instructions.Trim(),
        };

        static List<string> Tidy(IEnumerable<string> values) => values.Select(v => v.Trim()).Where(v => v.Length > 0).ToList();
    }

    private static List<Speaker> GetSpeakers(SpeechSettingsDto settings)
    {
        var speakers =
            from provider in settings.Providers
            from model in provider.Models
            from voice in provider.Voices
            select new Speaker(provider, model, SpeechVoiceDto.Parse(voice));

        return speakers.DistinctBy(s => s.Id).ToList();
    }

    private static Speaker GetSpeaker(SpeechSettingsDto settings, string id) =>
        GetSpeakers(settings).Find(s => s.Id == id) ?? throw new KavitaNotFoundException();

    private static bool IsUsed(SpeechSettingsDto settings, Narration narration) =>
        GetSpeakers(settings).Exists(s => new Narration(narration.ChapterId, s) == narration);

    private static string Mask(string secret) => "*".Repeat(secret.Length);

    private async Task<Chapter> GetChapterAsync(int chapterId, CancellationToken ct)
    {
        return await cacheService.Ensure(chapterId, ct: ct) ?? throw new KavitaNotFoundException();
    }

    private async Task<List<PassageDto>> ReadAsync(SpeechSettingsDto settings, Chapter chapter, IEnumerable<int> pages, CancellationToken ct)
    {
        var path = cacheService.GetCachedFile(chapter);

        return chapter.Files.First().Format == MangaFormat.Pdf
            ? PdfPassageReader.Read(path, pages, settings.PassageLength, settings.MaxPassageLength, ct)
            : await EpubPassageReader.ReadAsync(path, pages, settings.PassageLength, settings.MaxPassageLength, ct);
    }

    private List<PassageDto> GetMissing(Narration narration, List<PassageDto> passages)
    {
        var ready = GetFiles(narration).Select(f => f.Name).ToHashSet();

        return passages.Where(p => !ready.Contains(Narration.GetFileName(p))).ToList();
    }

    private Task<Stream> OpenAudioAsync(Speaker speaker, Narration narration, PassageDto passage, bool whole, CancellationToken ct)
    {
        return speechCache.OpenAsync(GetPath(narration, passage),
            token => speechClient.SynthesizeAsync(speaker, passage.Text, token), TimeSpan.FromSeconds(speaker.Provider.Timeout), whole, ct);
    }

    /// <summary>
    /// The books that have audio or are getting it, once for every voice
    /// </summary>
    private List<Narration> GetNarrations()
    {
        return directoryService.GetDirectories(AudioDirectory).SelectMany(directoryService.GetDirectories)
            .Select(d => Narration.Parse(Path.GetRelativePath(AudioDirectory, d))).Union(Generating.Keys).ToList();
    }

    private FileInfo[] GetFiles(Narration narration)
    {
        var directory = new DirectoryInfo(GetDirectory(narration));

        return directory.Exists ? directory.GetFiles("*.opus") : [];
    }

    private string GetDirectory(Narration narration) => Path.Join(AudioDirectory, $"{narration}");

    private string GetPath(Narration narration, PassageDto passage) => Path.Join(GetDirectory(narration), Narration.GetFileName(passage));
}
