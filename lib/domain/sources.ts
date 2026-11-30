/** How many different sites the sources come from (www. ignored): published history needs at least two. */
export function sourceSites(sources: { url: string }[]): number {
  return new Set(sources.map((x) => {
    try { return new URL(x.url).hostname.replace(/^www\./, ''); } catch { return x.url; }
  })).size;
}
