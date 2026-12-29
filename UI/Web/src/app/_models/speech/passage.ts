/**
 * A stretch of a page that is read out in one go, and where to find it
 */
export type Passage = EpubPassage | PdfPassage;

export interface EpubPassage {
  /**
   * The block it starts in, in the form reading progress is saved
   */
  xPath: string;
  /**
   * Where it starts, counted in the non-whitespace characters of the page
   */
  start: number;
  end: number;
}

export interface PdfPassage {
  /**
   * Can go on over the page
   */
  lines: PdfLine[];
}

/**
 * Where a line is, as parts of the width and height of its page
 */
export interface PdfLine {
  page: number;
  left: number;
  top: number;
  width: number;
  height: number;
}
