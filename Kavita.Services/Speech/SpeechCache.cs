using System;
using System.Collections.Concurrent;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace Kavita.Services.Speech;

/// <summary>
/// Audio files that can be played while they are being made. Synthesis only writes the file and playback only reads it,
/// so listeners share one synthesis and it finishes even when they leave
/// </summary>
public sealed class SpeechCache
{
    private readonly ConcurrentDictionary<string, Lazy<Recording>> _recordings = new();

    /// <summary>
    /// Opens the audio at <paramref name="path"/>, making it first when it does not exist. Returns once there is something to play
    /// </summary>
    /// <param name="path"></param>
    /// <param name="synthesize"></param>
    /// <param name="timeout">For all of the synthesis</param>
    /// <param name="whole">Wait for all of it</param>
    /// <param name="ct">Stops the wait, not the synthesis</param>
    public async Task<Stream> OpenAsync(string path, Func<CancellationToken, Task<Stream>> synthesize, TimeSpan timeout, bool whole,
        CancellationToken ct = default)
    {
        if (File.Exists(path)) return File.OpenRead(path);

        var recording = _recordings.GetOrAdd(path, key => new Lazy<Recording>(() =>
            new Recording(key, synthesize, timeout, () => _recordings.TryRemove(key, out _)))).Value;

        return await recording.OpenAsync(whole, ct);
    }

    private sealed class Recording
    {
        private readonly Lock _renaming = new();
        private readonly Task _started;
        private readonly Task _finished;
        private volatile TaskCompletionSource _growth = CreateSignal();
        private string _path;

        public Recording(string path, Func<CancellationToken, Task<Stream>> synthesize, TimeSpan timeout, Action onFinished)
        {
            _path = $"{path}.part";
            _started = _growth.Task;
            _finished = Task.Run(async () =>
            {
                try
                {
                    await RecordAsync(path, synthesize, timeout);
                }
                finally
                {
                    onFinished();
                }
            });
        }

        public async Task<Stream> OpenAsync(bool whole, CancellationToken ct)
        {
            await Task.WhenAny(whole ? _finished : _started, _finished).WaitAsync(ct);
            if (!_finished.IsCompleted) return new Playback(this, OpenFile());

            await _finished;

            return OpenFile();
        }

        private async Task RecordAsync(string path, Func<CancellationToken, Task<Stream>> synthesize, TimeSpan timeout)
        {
            using var deadline = new CancellationTokenSource(timeout);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);

            try
            {
                await using (var file = new FileStream(_path, FileMode.Create, FileAccess.Write, FileShare.Read | FileShare.Delete, 0, true))
                await using (var audio = await synthesize(deadline.Token))
                {
                    var buffer = new byte[16 * 1024];
                    int read;
                    while ((read = await audio.ReadAsync(buffer, deadline.Token)) > 0)
                    {
                        await file.WriteAsync(buffer.AsMemory(0, read), deadline.Token);
                        Interlocked.Exchange(ref _growth, CreateSignal()).SetResult();
                    }

                    if (file.Length == 0) throw new IOException("The speech service sent no audio");
                }

                lock (_renaming)
                {
                    File.Move(_path, path, true);
                    _path = path;
                }
            }
            catch (Exception ex)
            {
                File.Delete(_path);
                if (deadline.IsCancellationRequested) throw new TimeoutException("The speech service took too long", ex);
                throw;
            }
        }

        private FileStream OpenFile()
        {
            lock (_renaming)
            {
                return new FileStream(_path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 0, true);
            }
        }

        private static TaskCompletionSource CreateSignal() => new(TaskCreationOptions.RunContinuationsAsynchronously);

        /// <summary>
        /// Reads the file as it grows, and only ends when the recording does
        /// </summary>
        private sealed class Playback(Recording recording, FileStream file) : Stream
        {
            public override bool CanRead => true;
            public override bool CanSeek => false;
            public override bool CanWrite => false;
            public override long Length => throw new NotSupportedException();
            public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

            public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
            {
                while (true)
                {
                    // Taken before the read, so nothing that is written in between goes unnoticed
                    var growth = recording._growth.Task;
                    var isFinished = recording._finished.IsCompleted;

                    var read = await file.ReadAsync(buffer, cancellationToken);
                    if (read > 0) return read;

                    if (isFinished)
                    {
                        await recording._finished;
                        return 0;
                    }

                    await Task.WhenAny(growth, recording._finished).WaitAsync(cancellationToken);
                }
            }

            public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
                ReadAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

            public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
            public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
            public override void SetLength(long value) => throw new NotSupportedException();
            public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
            public override void Flush() { }

            protected override void Dispose(bool disposing)
            {
                if (disposing) file.Dispose();
                base.Dispose(disposing);
            }
        }
    }
}
