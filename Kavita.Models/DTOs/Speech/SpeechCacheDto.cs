using System;

namespace Kavita.Models.DTOs.Speech;
#nullable enable

/// <summary>
/// The audio kept for a book in one voice
/// </summary>
/// <param name="Id"></param>
/// <param name="Book">Null once the book is no longer in a library</param>
/// <param name="Model"></param>
/// <param name="Voice">Its name, or its id once the settings no longer have it</param>
/// <param name="Passages"></param>
/// <param name="Bytes"></param>
/// <param name="LastAddedUtc"></param>
/// <param name="IsUsed">False for what no one can listen to, as the book or the settings it was made with are gone</param>
/// <param name="IsGenerating"></param>
public sealed record SpeechCacheDto(string Id, SpeechCacheBookDto? Book, string Model, string Voice, int Passages, long Bytes,
    DateTime LastAddedUtc, bool IsUsed, bool IsGenerating);

public sealed record SpeechCacheBookDto(int SeriesId, int LibraryId, string SeriesName, string FileName);
