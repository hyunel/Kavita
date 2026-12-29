using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using HtmlAgilityPack;
using Kavita.Models.DTOs.Speech;
using Kavita.Services.Helpers;
using VersOne.Epub;

namespace Kavita.Services.Speech;
#nullable enable

/// <summary>
/// Turns the pages of an epub into passages. They are read as they are in the book, without what it takes to show them
/// </summary>
public sealed class EpubPassageReader
{
    private readonly HtmlNode _body;
    private readonly PassageBuilder _builder;
    /// <summary>
    /// The ids of the notes, which the reader hides until their marker is clicked
    /// </summary>
    private readonly HashSet<string?> _notes;
    /// <summary>
    /// The text that is read out and where it starts
    /// </summary>
    private readonly List<(HtmlTextNode Node, int Start)> _texts = [];

    private EpubPassageReader(HtmlNode body, PassageBuilder builder)
    {
        _body = body;
        _builder = builder;
        _notes = body.Descendants().Where(IsNoteMarker).Select(a => a.Attributes["href"]?.Value?.TrimStart('#'))
            .Where(id => !string.IsNullOrEmpty(id)).ToHashSet();
    }

    /// <param name="path"></param>
    /// <param name="pages"></param>
    /// <param name="mergeLength">Paragraphs share a passage up to this length</param>
    /// <param name="maxLength">Longer paragraphs are split</param>
    /// <param name="ct"></param>
    public static async Task<List<PassageDto>> ReadAsync(string path, IEnumerable<int> pages, int mergeLength, int maxLength, CancellationToken ct = default)
    {
        using var book = await EpubReader.OpenBookAsync(path, BookService.LenientBookReaderOptions);
        var files = await book!.GetReadingOrderAsync();
        var passages = new List<PassageDto>();
        foreach (var page in pages)
        {
            ct.ThrowIfCancellationRequested();
            if (files.ElementAtOrDefault(page) is not { } file) continue;

            var document = new HtmlDocument { OptionFixNestedTags = true };
            document.LoadHtml(BookService.EscapeTags(await file.ReadContentAsync()));
            if (document.DocumentNode.SelectSingleNode("//body") is not { } body) continue;

            passages.AddRange(new EpubPassageReader(body, new PassageBuilder(mergeLength, maxLength)).ReadPassages());
        }

        return passages;
    }

    private IEnumerable<PassageDto> ReadPassages()
    {
        Visit(_body, false);

        return _builder.Build().Select(p => new EpubPassageDto(p.Text, GetXPath(p.Start), p.Start, p.End));
    }

    private void Visit(HtmlNode node, bool isSilent)
    {
        if (node.Name is "script" or "style") return;

        if (node is HtmlTextNode text)
        {
            if (!isSilent) _texts.Add((text, _builder.Position));
            foreach (var character in HtmlEntity.DeEntitize(text.Text))
            {
                _builder.Append(character, isSilent);
            }

            return;
        }

        var isBlock = IsBlock(node);
        if (isBlock) _builder.EndParagraph();

        foreach (var child in node.ChildNodes)
        {
            Visit(child, isSilent || IsSilent(child));
        }

        if (isBlock) _builder.EndParagraph();
    }

    /// <summary>
    /// Images carry no text, so one inside a sentence does not end it
    /// </summary>
    private static bool IsBlock(HtmlNode node)
    {
        return node.Name is "br" or "hr" || (node.HasChildNodes && !AnnotationHelper.InlineTags.Contains(node.Name));
    }

    /// <summary>
    /// Text that is on the page but not part of what is read: ruby, note markers and the notes the reader hides
    /// </summary>
    private bool IsSilent(HtmlNode node)
    {
        return node.Name is "rt" or "rp"
               || IsNoteMarker(node)
               || _notes.Contains(node.Id)
               || (node.Name == "sup" && node.Descendants("a").Any());
    }

    private static bool IsNoteMarker(HtmlNode node)
    {
        return node.Name == "a" && node.GetAttributeValue("epub:type", string.Empty) == "noteref";
    }

    private string GetXPath(int position)
    {
        var node = _texts.FindLast(text => text.Start <= position).Node;

        return "//body" + node.Ancestors().First(IsBlock).XPath[_body.XPath.Length..];
    }
}
