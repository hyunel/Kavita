using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Kavita.API.Attributes;
using Kavita.API.Services;
using Kavita.Common;
using Kavita.Models.Constants;
using Kavita.Models.DTOs.Speech;
using Kavita.Server.Attributes;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Kavita.Server.Controllers;

/// <summary>
/// Listening to epubs and pdfs
/// </summary>
public class SpeechController(ISpeechService speechService) : BaseApiController
{
    private CancellationToken RequestAborted => HttpContext.RequestAborted;

    [HttpGet("options")]
    public async Task<ActionResult<SpeechOptionsDto>> GetOptions()
    {
        return Ok(await speechService.GetOptionsAsync(RequestAborted));
    }

    /// <summary>
    /// What is read out on a page, in order
    /// </summary>
    [HttpGet("passages")]
    [ChapterAccess]
    public async Task<ActionResult<IReadOnlyList<PassageDto>>> GetPassages(int chapterId, int page)
    {
        return Ok(await speechService.GetPassagesAsync(chapterId, page, RequestAborted));
    }

    /// <summary>
    /// The audio of a passage. Plays while it is being made
    /// </summary>
    [HttpGet("audio")]
    [ChapterAccess]
    [SkipDeviceTracking]
    public Task<ActionResult> GetAudio(int chapterId, int page, int index, string voice)
    {
        return StreamAsync(() => speechService.OpenAudioAsync(chapterId, page, index, voice, RequestAborted));
    }

    [HttpGet("book")]
    [ChapterAccess]
    public async Task<ActionResult<SpeechBookDto>> GetBook(int chapterId, string voice)
    {
        return Ok(await speechService.GetBookAsync(chapterId, voice, RequestAborted));
    }

    /// <summary>
    /// Makes all audio of a book in the background
    /// </summary>
    [HttpPost("book")]
    [Authorize(PolicyGroups.AdminPolicy)]
    [ChapterAccess]
    public async Task<ActionResult> StartBook(int chapterId, string voice)
    {
        await speechService.StartBookAsync(UserId, chapterId, voice, RequestAborted);

        return Ok();
    }

    [HttpPost("stop-book")]
    [Authorize(PolicyGroups.AdminPolicy)]
    public ActionResult StopBook(string id)
    {
        speechService.StopBook(id);

        return Ok();
    }

    [HttpGet("settings")]
    [Authorize(PolicyGroups.AdminPolicy)]
    public async Task<ActionResult<SpeechSettingsDto>> GetSettings()
    {
        return Ok(await speechService.GetSettingsAsync(RequestAborted));
    }

    [HttpPost("settings")]
    [Authorize(PolicyGroups.AdminPolicy)]
    public async Task<ActionResult<SpeechSettingsDto>> UpdateSettings(SpeechSettingsDto settings)
    {
        await speechService.UpdateSettingsAsync(settings, RequestAborted);

        return Ok(await speechService.GetSettingsAsync(RequestAborted));
    }

    /// <summary>
    /// The models a provider has, which does not have to be saved yet. Empty when it does not tell
    /// </summary>
    [HttpPost("models")]
    [Authorize(PolicyGroups.AdminPolicy)]
    public async Task<ActionResult<IReadOnlyList<string>>> GetModels(SpeechProviderDto provider)
    {
        return Ok(await speechService.GetModelsAsync(provider, RequestAborted));
    }

    [HttpPost("preview")]
    [Authorize(PolicyGroups.AdminPolicy)]
    public Task<ActionResult> Preview(SpeechPreviewDto preview)
    {
        return StreamAsync(() => speechService.PreviewAsync(preview, RequestAborted));
    }

    /// <summary>
    /// All audio by book and voice, first what is being made and then the largest. Also what the settings no longer use
    /// </summary>
    [HttpGet("cache")]
    [Authorize(PolicyGroups.AdminPolicy)]
    public async Task<ActionResult<IList<SpeechCacheDto>>> GetCache()
    {
        return Ok(await speechService.GetCacheAsync(RequestAborted));
    }

    [HttpPost("delete-audio")]
    [Authorize(PolicyGroups.AdminPolicy)]
    public ActionResult DeleteAudio(IList<string> ids)
    {
        speechService.DeleteAudio(ids);

        return Ok();
    }

    private async Task<ActionResult> StreamAsync(Func<Task<Stream>> open)
    {
        try
        {
            var audio = await open();
            // Nginx would otherwise hold back the start
            Response.Headers["X-Accel-Buffering"] = "no";

            return File(audio, "audio/ogg", enableRangeProcessing: true);
        }
        catch (Exception ex) when (ex is KavitaException or HttpRequestException or IOException or TimeoutException)
        {
            return StatusCode(StatusCodes.Status502BadGateway, ex.Message);
        }
    }
}
