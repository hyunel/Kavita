using Kavita.Models.DTOs.Speech;

namespace Kavita.Services.Speech;

/// <summary>
/// A voice and what makes it speak, which is what listeners choose between
/// </summary>
public sealed record Speaker(SpeechProviderDto Provider, string Model, SpeechVoiceDto Voice)
{
    /// <summary>
    /// What listeners know it by. Stays the same when the provider is renamed or moves
    /// </summary>
    public string Id => $"{Provider.Id}/{Model}/{Voice.Id}";
}
