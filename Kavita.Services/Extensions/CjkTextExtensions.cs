using System.Text;
using Kavita.Services.Metadata;

namespace Kavita.Services.Extensions;

public static class CjkTextExtensions
{
    /// <summary>
    /// Counts the letters in a text. Chinese and Japanese put no spaces between words, so each of their
    /// characters weighs as much as an average word and
    /// <see cref="WordCountAnalyzerService.GetWordCount"/> turns it into exactly one word.
    /// Korean separates words with spaces and keeps the average, like any other script
    /// </summary>
    public static int CountWordLetters(this string text)
    {
        var count = 0;
        // Runes, as the rarer ideographs are surrogate pairs and char.IsLetter ignores those
        foreach (var rune in text.EnumerateRunes())
        {
            if (IsUnspacedCharacter(rune))
            {
                count += WordCountAnalyzerService.AverageCharactersPerWord;
            }
            else if (Rune.IsLetter(rune))
            {
                count++;
            }
        }

        return count;
    }

    private static bool IsUnspacedCharacter(Rune rune)
    {
        // The ideographic zero is a number in Unicode, not a letter
        if (rune.Value == 0x3007) return true;

        // The kana blocks also hold punctuation and combining marks
        if (!Rune.IsLetter(rune)) return false;

        return rune.Value
            is 0x3005 or 0x3006 // Iteration mark, closing mark
            or (>= 0x3040 and <= 0x30FF) // Hiragana, Katakana
            or (>= 0x31F0 and <= 0x31FF) // Katakana extensions
            or (>= 0x3400 and <= 0x4DBF) // Ideographs extension A
            or (>= 0x4E00 and <= 0x9FFF) // Ideographs
            or (>= 0xF900 and <= 0xFAFF) // Compatibility ideographs
            or (>= 0xFF66 and <= 0xFF9D) // Halfwidth Katakana
            or (>= 0x20000 and <= 0x3FFFF); // Ideographs extension B and up
    }
}
