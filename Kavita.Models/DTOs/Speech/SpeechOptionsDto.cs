using System.Collections.Generic;

namespace Kavita.Models.DTOs.Speech;

/// <summary>
/// What a listener needs to know
/// </summary>
/// <param name="Groups">The first voice is the default. Empty when listening is not set up</param>
/// <param name="Prefetch"><inheritdoc cref="SpeechSettingsDto.Prefetch" path="/summary"/></param>
public sealed record SpeechOptionsDto(IReadOnlyList<SpeechVoiceGroupDto> Groups, int Prefetch);
