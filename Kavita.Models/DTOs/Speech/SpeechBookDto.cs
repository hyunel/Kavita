namespace Kavita.Models.DTOs.Speech;

/// <summary>
/// How much of a book has audio in one voice
/// </summary>
/// <param name="Id">Of the audio</param>
/// <param name="Ready">Passages with audio</param>
/// <param name="Total">Passages in the book</param>
/// <param name="MissingCharacters">Text the speech service still has to read, which is what most of them bill</param>
/// <param name="Bytes">Size of the audio</param>
/// <param name="IsGenerating"></param>
public sealed record SpeechBookDto(string Id, int Ready, int Total, int MissingCharacters, long Bytes, bool IsGenerating);
