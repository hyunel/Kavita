using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Kavita.Models.DTOs.Speech;

namespace Kavita.API.Services;

/// <summary>
/// Reads epubs and pdfs out loud. Audio is kept in <c>config/audio/{chapterId}/{voice}</c> until an admin deletes it, as making it again costs time and money
/// </summary>
public interface ISpeechService
{
    /// <summary>
    /// The settings without the key, which does not leave the server
    /// </summary>
    Task<SpeechSettingsDto> GetSettingsAsync(CancellationToken ct = default);
    Task UpdateSettingsAsync(SpeechSettingsDto dto, CancellationToken ct = default);
    Task<SpeechOptionsDto> GetOptionsAsync(CancellationToken ct = default);
    /// <summary>
    /// The models a provider has, which does not have to be saved yet. Empty when it does not tell, any name can still be set
    /// </summary>
    Task<IReadOnlyList<string>> GetModelsAsync(SpeechProviderDto dto, CancellationToken ct = default);
    Task<Stream> PreviewAsync(SpeechPreviewDto dto, CancellationToken ct = default);

    /// <summary>
    /// What is read out on a page, in order
    /// </summary>
    Task<IReadOnlyList<PassageDto>> GetPassagesAsync(int chapterId, int page, CancellationToken ct = default);
    /// <summary>
    /// The audio of a passage as opus. Returns once there is something to play, the rest follows while it is being made
    /// </summary>
    /// <param name="chapterId"></param>
    /// <param name="page"></param>
    /// <param name="index"></param>
    /// <param name="voice">Its id from <see cref="GetOptionsAsync"/>, which also stands for a provider and model</param>
    /// <param name="ct"></param>
    Task<Stream> OpenAudioAsync(int chapterId, int page, int index, string voice, CancellationToken ct = default);

    Task<SpeechBookDto> GetBookAsync(int chapterId, string voice, CancellationToken ct = default);
    Task StartBookAsync(int userId, int chapterId, string voice, CancellationToken ct = default);
    void StopBook(string id);
    /// <summary>
    /// Makes the audio a book does not have yet. Stops at the first failure, starting it again goes on from there
    /// </summary>
    Task GenerateBookAsync(int userId, int chapterId, string voice, CancellationToken ct = default);

    /// <summary>
    /// All audio by book and voice, first what is being made and then the largest. Also what the settings no longer use
    /// </summary>
    Task<IList<SpeechCacheDto>> GetCacheAsync(CancellationToken ct = default);
    void DeleteAudio(IEnumerable<string> ids);
}
