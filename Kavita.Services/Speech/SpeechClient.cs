using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Threading;
using System.Threading.Tasks;
using Kavita.Common;
using Kavita.Models.DTOs.Speech;

namespace Kavita.Services.Speech;

public sealed class SpeechClient(HttpClient httpClient)
{
    /// <summary>
    /// Returns the audio as soon as the service starts to send it. In opus, as Chrome only starts an mp3 once it has a minute of it
    /// </summary>
    public async Task<Stream> SynthesizeAsync(Speaker speaker, string text, CancellationToken ct = default)
    {
        var body = new Dictionary<string, string>
        {
            ["model"] = speaker.Model,
            ["input"] = text,
            ["voice"] = speaker.Voice.Id,
            ["response_format"] = "opus",
        };
        // Not every service accepts a field it does not know
        if (speaker.Provider.Instructions.Length > 0)
        {
            body["instructions"] = speaker.Provider.Instructions;
        }

        using var request = CreateRequest(HttpMethod.Post, speaker.Provider, "audio/speech");
        request.Content = JsonContent.Create(body);

        var response = await httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        if (response.IsSuccessStatusCode) return await response.Content.ReadAsStreamAsync(ct);

        using (response)
        {
            throw new KavitaException($"{(int) response.StatusCode} {await response.Content.ReadAsStringAsync(ct)}".TrimEnd());
        }
    }

    public async Task<IReadOnlyList<string>> GetModelsAsync(SpeechProviderDto provider, CancellationToken ct = default)
    {
        using var request = CreateRequest(HttpMethod.Get, provider, "models");
        using var response = await httpClient.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
        var models = await response.Content.ReadFromJsonAsync<ModelList>(ct);

        return models!.Data.Select(model => model.Id).ToList();
    }

    private static HttpRequestMessage CreateRequest(HttpMethod method, SpeechProviderDto provider, string path)
    {
        var request = new HttpRequestMessage(method, $"{provider.BaseUrl}/{path}");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", provider.ApiKey);

        return request;
    }

    private sealed record ModelList(IReadOnlyList<Model> Data);

    private sealed record Model(string Id);
}
