namespace Kavita.Models.Entities.User;
#nullable enable

/// <summary>
/// The part of <see cref="AppUserPreferences"/> that only this fork has. In a table of its own, as migrations of upstream drop
/// columns they do not know
/// </summary>
public class AppUserForkPreferences
{
    /// <summary>
    /// What books are read out with, which also stands for a provider and model. Null for the default, may be one that is no longer there
    /// </summary>
    public string? SpeechVoice { get; set; }
    public double SpeechRate { get; set; } = 1;
}
