using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace Kavita.Models.DTOs.Speech;

/// <summary>
/// A stretch of a page that is read out in one go, and where the reader finds it
/// </summary>
/// <param name="Text"></param>
[JsonDerivedType(typeof(EpubPassageDto))]
[JsonDerivedType(typeof(PdfPassageDto))]
public abstract record PassageDto([property: JsonIgnore] string Text);

/// <param name="Text"></param>
/// <param name="XPath">The block it starts in, in the form reading progress is saved</param>
/// <param name="Start">Where it starts, counted in the non-whitespace characters of the page</param>
/// <param name="End"></param>
public sealed record EpubPassageDto(string Text, string XPath, int Start, int End) : PassageDto(Text);

/// <param name="Text"></param>
/// <param name="Lines">Can go on over the page</param>
public sealed record PdfPassageDto(string Text, IReadOnlyList<PdfLineDto> Lines) : PassageDto(Text);

/// <summary>
/// Where a line is, as parts of the width and height of its page
/// </summary>
public sealed record PdfLineDto(int Page, double Left, double Top, double Width, double Height);
