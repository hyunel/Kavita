using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;

namespace Kavita.Models.DTOs.Speech;

/// <summary>
/// Listening is off until there is a provider with a model and a voice
/// </summary>
public sealed record SpeechSettingsDto
{
    public IList<SpeechProviderDto> Providers { get; set; } = [];
    /// <summary>
    /// Short paragraphs, like dialogue, are read in one go up to this many characters
    /// </summary>
    [Range(0, 4000)]
    public int PassageLength { get; set; } = 200;
    /// <summary>
    /// The most characters the service gets at once. Longer paragraphs are split, where a sentence ends if possible
    /// </summary>
    [Range(100, 4000)]
    public int MaxPassageLength { get; set; } = 1200;
    /// <summary>
    /// How many passages a listener loads ahead
    /// </summary>
    [Range(0, 10)]
    public int Prefetch { get; set; } = 2;
}
