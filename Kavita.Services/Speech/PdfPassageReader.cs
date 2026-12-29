using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading;
using Docnet.Core;
using Docnet.Core.Models;
using Docnet.Core.Readers;
using Kavita.Models.DTOs.Speech;

namespace Kavita.Services.Speech;
#nullable enable

/// <summary>
/// Turns the pages of a pdf into passages. A pdf only knows where its characters are, so the paragraphs are told from
/// the layout. One that goes on over the page belongs to the page it starts on. Scans have no text, and so no passages
/// </summary>
public sealed class PdfPassageReader : IDisposable
{
    /// <summary>
    /// How much of a page at the top and bottom can hold its number and a running title
    /// </summary>
    private const double Margin = 0.1;
    /// <summary>
    /// What pdfium makes of the hyphen of a word that is broken at the end of a line
    /// </summary>
    private const char LineHyphen = '\u0002';

    private readonly IDocReader _document;
    private readonly int _pageCount;
    private readonly Dictionary<int, List<Line>> _pages = [];

    private PdfPassageReader(string path)
    {
        // Positions are whole numbers, the scale makes them precise
        _document = DocLib.Instance.GetDocReader(path, new PageDimensions(4d));
        _pageCount = _document.GetPageCount();
    }

    public void Dispose()
    {
        _document.Dispose();
    }

    /// <param name="path"></param>
    /// <param name="pages"></param>
    /// <param name="mergeLength">Paragraphs share a passage up to this length</param>
    /// <param name="maxLength">Longer paragraphs are split</param>
    /// <param name="ct"></param>
    public static List<PassageDto> Read(string path, IEnumerable<int> pages, int mergeLength, int maxLength, CancellationToken ct = default)
    {
        using var reader = new PdfPassageReader(path);
        var passages = new List<PassageDto>();
        foreach (var page in pages)
        {
            ct.ThrowIfCancellationRequested();
            passages.AddRange(reader.ReadPassages(page, new PassageBuilder(mergeLength, maxLength)));
        }

        return passages;
    }

    private IEnumerable<PassageDto> ReadPassages(int page, PassageBuilder builder)
    {
        var lines = new List<(Line Line, int Start, int End)>();
        foreach (var (line, startsParagraph) in GetParagraphLines(page))
        {
            if (startsParagraph) builder.EndParagraph();

            var start = builder.Position;
            foreach (var character in line.Text)
            {
                builder.Append(character);
            }

            lines.Add((line, start, builder.Position));
        }

        return builder.Build().Select(p => new PdfPassageDto(p.Text,
            lines.Where(l => l.Start < p.End && l.End > p.Start).Select(l => l.Line.Position).ToList()));
    }

    /// <summary>
    /// The lines of the paragraphs that start on a page. The last one can go on over the page
    /// </summary>
    private IEnumerable<(Line Line, bool StartsParagraph)> GetParagraphLines(int page)
    {
        var hasStarted = false;
        var previous = GetBody(page - 1).LastOrDefault();
        for (var number = page; GetBody(number) is { Count: > 0 } lines; number++)
        {
            foreach (var line in lines)
            {
                var startsParagraph = StartsParagraph(previous, line);
                if (startsParagraph && number > page) yield break;

                hasStarted |= startsParagraph;
                if (hasStarted) yield return (line, startsParagraph);
                previous = line;
            }

            if (!hasStarted) yield break;
        }
    }

    private static bool StartsParagraph(Line? previous, Line line)
    {
        // A heading or a note
        if (previous == null || line.IsApart || Math.Abs(line.FontSize - previous.FontSize) > previous.FontSize / 10) return true;
        if (!previous.EndsSentence) return false;

        // An indent, a line that was left short, or another column or page
        var height = line.Box.Bottom - line.Box.Top;

        return line.Box.Left - previous.Box.Left > height / 2
               || line.Box.Right - previous.Box.Right > height
               || line.Box.Top < previous.Box.Top;
    }

    /// <summary>
    /// A page without its number and running title, which is one that pages nearby have too
    /// </summary>
    private List<Line> GetBody(int page)
    {
        int[] nearby = [page - 2, page - 1, page + 1, page + 2];
        var titles = nearby.SelectMany(GetLines).Where(l => l.IsInMargin).Select(l => l.Title).Append(string.Empty).ToHashSet();

        return GetLines(page).Where(l => !l.IsInMargin || !titles.Contains(l.Title)).ToList();
    }

    private List<Line> GetLines(int page)
    {
        if (page < 0 || page >= _pageCount) return [];
        if (!_pages.TryGetValue(page, out var lines)) _pages[page] = lines = ReadLines(page);

        return lines;
    }

    private List<Line> ReadLines(int number)
    {
        using var page = _document.GetPageReader(number);
        var characters = page.GetCharacters().ToList();
        // Leaves out what is stamped along the side of a page. All of a page can also be sideways
        var isPageSideways = characters.Count(IsSideways) > characters.Count / 2;

        var lines = new List<Line>();
        var line = new List<Character>();
        foreach (var character in characters)
        {
            var isBreak = character.Char is '\r' or '\n' or LineHyphen;
            if (!isBreak && IsSideways(character) == isPageSideways) line.Add(character);
            if (isBreak) EndLine(character.Char == LineHyphen);
        }

        EndLine(false);
        MarkApart(lines);

        return lines;

        void EndLine(bool isHyphenated)
        {
            if (line.Exists(c => !char.IsWhiteSpace(c.Char))) lines.Add(new Line(number, page, line, isHyphenated));
            line.Clear();
        }
    }

    /// <summary>
    /// Finds the lines with more space before them than there usually is on the page
    /// </summary>
    private static void MarkApart(List<Line> lines)
    {
        var spacings = lines.Zip(lines.Skip(1), (previous, line) => line.Box.Top - previous.Box.Top).ToList();
        var usual = spacings.Where(s => s > 0).Order().ToList();
        for (var i = 0; i < spacings.Count; i++)
        {
            lines[i + 1].IsApart = spacings[i] > usual.ElementAtOrDefault(usual.Count / 2) * 1.5;
        }
    }

    private static bool IsSideways(Character character) => Math.Abs(Math.Sin(character.Angle)) > 0.7;

    private sealed class Line
    {
        public string Text { get; }
        public BoundBox Box { get; }
        public double FontSize { get; }
        public PdfLineDto Position { get; }
        public bool IsInMargin { get; }
        public bool IsApart { get; set; }

        /// <summary>
        /// The text without page numbers
        /// </summary>
        public string Title => string.Concat(Text.Where(char.IsLetter));
        public bool EndsSentence => Text.TrimEnd(' ', '"', '\'', ')', '”', '’', '」', '』', '）') is [.., '.' or '!' or '?' or '…' or '。' or '！' or '？'];

        public Line(int number, IPageReader page, List<Character> characters, bool isHyphenated)
        {
            var visible = characters.Where(c => !char.IsWhiteSpace(c.Char)).ToList();
            double width = page.GetPageWidth();
            double height = page.GetPageHeight();

            Box = new BoundBox(visible.Min(c => c.Box.Left), visible.Min(c => c.Box.Top), visible.Max(c => c.Box.Right), visible.Max(c => c.Box.Bottom));
            FontSize = visible.GroupBy(c => c.FontSize).MaxBy(g => g.Count())!.Key;
            Text = GetText(characters, isHyphenated);
            IsInMargin = Box.Bottom < height * Margin || Box.Top > height * (1 - Margin);
            Position = new PdfLineDto(number, Box.Left / width, Box.Top / height, (Box.Right - Box.Left) / width, (Box.Bottom - Box.Top) / height);
        }

        private static string GetText(List<Character> characters, bool isHyphenated)
        {
            var text = string.Concat(characters.Select(c => Normalize(c.Char)));

            // Chinese and Japanese go on without a space
            return !isHyphenated && text[^1] is < '\u2E80' or (>= '\uAC00' and <= '\uD7A3') ? $"{text} " : text;
        }

        /// <summary>
        /// Fonts mix up characters with the radicals that look the same
        /// </summary>
        private static string Normalize(char character)
        {
            var text = character.ToString();

            return character is >= '\u2E80' and <= '\u2FDF' ? text.Normalize(NormalizationForm.FormKC) : text;
        }
    }
}
