using System.Collections.Generic;

namespace Kavita.Models.DTOs.Speech;

/// <summary>
/// The voices of one model
/// </summary>
/// <param name="Provider">Its name</param>
/// <param name="Model"></param>
/// <param name="Voices"></param>
public sealed record SpeechVoiceGroupDto(string Provider, string Model, IReadOnlyList<SpeechVoiceDto> Voices);
