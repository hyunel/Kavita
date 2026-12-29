using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using Kavita.Models.Attributes;
using Kavita.Models.Entities.Enums;

namespace Kavita.Models.DTOs.Speech;

/// <summary>
/// How to reach a speech service that speaks the OpenAI protocol. Listeners get to choose any of its voices with any of its models
/// </summary>
public sealed record SpeechProviderDto
{
    /// <summary>
    /// 0 until it is saved
    /// </summary>
    public int Id { get; set; }
    /// <summary>
    /// What listeners see
    /// </summary>
    [Required]
    [ExportScrub(ExportScrubKind.FreeText)]
    public string Name { get; set; } = string.Empty;
    /// <example>https://api.openai.com/v1</example>
    [Required]
    [ExportScrub(ExportScrubKind.Host)]
    public string BaseUrl { get; set; } = string.Empty;
    /// <summary>
    /// Optional, self-hosted services often have none
    /// </summary>
    [ExportScrub(ExportScrubKind.Random)]
    public string ApiKey { get; set; } = string.Empty;
    [ExportScrub(ExportScrubKind.FreeText)]
    public IList<string> Models { get; set; } = [];
    /// <inheritdoc cref="SpeechVoiceDto.Parse"/>
    [ExportScrub(ExportScrubKind.FreeText)]
    public IList<string> Voices { get; set; } = [];
    /// <summary>
    /// How to read, for models that can be told. Optional
    /// </summary>
    [ExportScrub(ExportScrubKind.FreeText)]
    public string Instructions { get; set; } = string.Empty;
    /// <summary>
    /// How many passages are made at the same time for whole books, which take turns. What someone listens to does not wait for it
    /// </summary>
    [Range(1, 32)]
    public int Concurrency { get; set; } = 3;
    /// <summary>
    /// Seconds the service gets for one passage
    /// </summary>
    [Range(10, 3600)]
    public int Timeout { get; set; } = 300;
}
