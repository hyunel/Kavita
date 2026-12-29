using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using Kavita.Models.DTOs.Speech;

namespace Kavita.Services.Speech;

/// <summary>
/// A book read by one voice. Its directory is named after everything that shapes how that sounds, so other settings never
/// play what was made before, and it is still known whose voice that was
/// </summary>
/// <param name="ChapterId"></param>
/// <param name="Model"></param>
/// <param name="Voice"></param>
/// <param name="Style">Stands for the settings that are too long for a name</param>
internal sealed record Narration(int ChapterId, string Model, string Voice, string Style)
{
    /// <summary>
    /// Escaping leaves none in a model or voice
    /// </summary>
    private const char Separator = '@';

    public Narration(int chapterId, Speaker speaker)
        : this(chapterId, speaker.Model, speaker.Voice.Id, Hash($"{speaker.Provider.BaseUrl}\n{speaker.Provider.Instructions}")[..8]) { }

    /// <param name="directory">As from <see cref="ToString"/></param>
    public static Narration Parse(string directory)
    {
        var parts = Path.GetFileName(directory).Split(Separator);

        return new Narration(int.Parse(Path.GetDirectoryName(directory)!), Uri.UnescapeDataString(parts[0]), Uri.UnescapeDataString(parts[1]), parts[2]);
    }

    /// <summary>
    /// The directory, below the one for all audio
    /// </summary>
    public override string ToString() =>
        Path.Join($"{ChapterId}", string.Join(Separator, Uri.EscapeDataString(Model), Uri.EscapeDataString(Voice), Style));

    public static string GetFileName(PassageDto passage) => $"{Hash(passage.Text)}.opus";

    private static string Hash(string text) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(text)));
}
