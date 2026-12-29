interface Download {
  controller: AbortController;
  /**
   * Set once all of it is there
   */
  objectUrl?: string;
}

/**
 * Loads audio before it is its turn
 */
export class AudioPreloader {

  private readonly downloads = new Map<string, Download>();

  constructor(private readonly fetchAudio: (url: string, init: RequestInit) => Promise<Response>) {}

  async load(url: string) {
    if (this.downloads.has(url)) return;

    const controller = new AbortController();
    const download: Download = {controller};
    this.downloads.set(url, download);

    try {
      const response = await this.fetchAudio(url, {signal: controller.signal});
      const blob = await response.blob();
      if (!controller.signal.aborted) download.objectUrl = URL.createObjectURL(blob);
    } catch {
      // Loaded again when it is its turn, which is when a failure matters
      if (!controller.signal.aborted) this.downloads.delete(url);
    }
  }

  /**
   * What to play now. Whatever is not there yet is up to the element, rather than loaded twice
   */
  take(url: string) {
    const objectUrl = this.downloads.get(url)?.objectUrl;
    if (!objectUrl) this.drop(url);

    return objectUrl ?? url;
  }

  /**
   * Drops all others
   */
  keep(urls: string[]) {
    for (const url of this.downloads.keys()) {
      if (!urls.includes(url)) this.drop(url);
    }
  }

  private drop(url: string) {
    const download = this.downloads.get(url);
    download?.controller.abort();
    if (download?.objectUrl) URL.revokeObjectURL(download.objectUrl);
    this.downloads.delete(url);
  }
}
