using System;

namespace Kavita.Models.DTOs.Speech;

/// <param name="Id">What the speech service knows it by</param>
/// <param name="Name">What listeners see</param>
public sealed record SpeechVoiceDto(string Id, string Name)
{
    /// <summary>
    /// Reads "Name=id", or just the id where that says enough
    /// </summary>
    public static SpeechVoiceDto Parse(string voice)
    {
        var parts = voice.Split('=', 2, StringSplitOptions.TrimEntries);

        return parts.Length == 2 ? new SpeechVoiceDto(parts[1], parts[0]) : new SpeechVoiceDto(voice, voice);
    }
}
