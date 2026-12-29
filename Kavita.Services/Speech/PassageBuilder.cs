using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace Kavita.Services.Speech;
#nullable enable

/// <summary>
/// A stretch of text that is read out in one go
/// </summary>
/// <param name="Text"></param>
/// <param name="Start">Where it starts, counted in the non-whitespace characters of the page</param>
/// <param name="End"></param>
internal sealed record Passage(string Text, int Start, int End);

/// <summary>
/// Divides the text of a page into passages. They only break where a paragraph ends, so a voice never has to pick up
/// its tone halfway. Short paragraphs, like dialogue, share a passage
/// </summary>
/// <param name="mergeLength">Paragraphs share a passage up to this length</param>
/// <param name="maxLength">Longer paragraphs are split</param>
internal sealed class PassageBuilder(int mergeLength, int maxLength)
{
    private readonly int _mergeLength = Math.Min(mergeLength, maxLength);
    private readonly List<Passage> _passages = [];
    private readonly StringBuilder _paragraph = new();
    private int _start;

    /// <summary>
    /// Non-whitespace characters so far
    /// </summary>
    public int Position { get; private set; }

    /// <param name="character"></param>
    /// <param name="isSilent">It is on the page but not read out</param>
    public void Append(char character, bool isSilent = false)
    {
        if (!isSilent) Read(character);
        if (!char.IsWhiteSpace(character)) Position++;
    }

    public void EndParagraph()
    {
        var text = _paragraph.ToString().TrimEnd();
        _paragraph.Clear();

        // Services fail on, or make noises for, a "* * *"
        if (!text.Any(char.IsLetterOrDigit)) return;

        if (_passages.LastOrDefault() is { } last && last.Text.Length + text.Length < _mergeLength)
        {
            _passages[^1] = last with { Text = $"{last.Text}\n{text}", End = Position };
            return;
        }

        _passages.Add(new Passage(text, _start, Position));
    }

    public IReadOnlyList<Passage> Build()
    {
        EndParagraph();

        return _passages;
    }

    private void Read(char character)
    {
        if (CanSplitBefore(character)) EndParagraph();

        var isSpace = char.IsWhiteSpace(character);
        if (_paragraph.Length == 0)
        {
            if (isSpace) return;

            _start = Position;
        }

        if (!isSpace) _paragraph.Append(character);
        else if (_paragraph[^1] != ' ') _paragraph.Append(' ');
    }

    private bool CanSplitBefore(char next)
    {
        // The last third is room to find the end of a sentence
        if (_paragraph.Length < maxLength * 2 / 3) return false;
        if (_paragraph.Length >= maxLength - 1) return !char.IsLowSurrogate(next);

        return _paragraph[^1] switch
        {
            '。' or '！' or '？' => !char.IsPunctuation(next),
            '.' or '!' or '?' => char.IsWhiteSpace(next),
            _ => false,
        };
    }
}
