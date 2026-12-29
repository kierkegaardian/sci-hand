import { assert, HttpError } from './http.ts';

export const templates = {
  totals: ['Recheck a total', 5, 'Identify the total and its component counts. Add the parts and compare with the stated total. Check for overlap or excluded categories.'],
  numbers: ['Recalculate a percentage', 10, 'Identify the numerator and denominator. Divide the counts, multiply by 100 and round to the precision shown. Check which group the authors counted.'],
  text: ['Compare the text and table', 10, 'Compare the specified table with the paragraph that cites it. Trace one specific claim to its cells and check units, group and time period.'],
  figures: ['Check a figure', 15, 'Read the specified figure alongside its caption and the paragraph discussing it. Match axes, units, labels and groups. Record exactly what the figure supports and any uncertainty.'],
  citations: ['Follow a citation', 15, 'Follow the specified citation. Compare the statement with the cited source, including scope and limitations. Link the source and give the exact passage location.']
} as const;
export type Kind = keyof typeof templates;
export interface PaperSource { doi: string; title: string; source: string; kinds: Kind[]; anchors: string }

export function parseDoi(input: string): string {
  let value = input.trim();
  try {
    if (/^https?:\/\//i.test(value)) {
      const url = new URL(value);
      value = url.searchParams.get('id') || decodeURIComponent(url.pathname).match(/\b10\.\d{4,9}\/.+$/i)?.[0] || '';
    }
  } catch { throw new HttpError(400, 'Enter a DOI or an article link containing one.'); }
  const doi = value.replace(/^doi:\s*/i, '').toLowerCase();
  assert(/^10\.\d{4,9}\/[a-z0-9_.;()/:+-]{1,200}$/.test(doi) && !doi.split('/').some(p => p === '.' || p === '..' || !p),
    400, 'Use a DOI like 10.1371/journal.pone.0253763 or an article URL that includes one.');
  return doi;
}

async function download(url: string): Promise<string> {
  const options: RequestInit = { redirect: 'manual', signal: AbortSignal.timeout(12000) };
  let response = await fetch(url, options);
  // The XML endpoint issues a temporary download link to the publisher's object store.
  if (url.startsWith('https://journals.plos.org/') && [301,302,303,307,308].includes(response.status)) {
    const location = new URL(response.headers.get('location') || '',url);
    if (!/^https:\/\/corpus-prod\.[a-f0-9]+\.r2\.cloudflarestorage\.com$/.test(location.origin)) throw new Error('Unknown article store');
    response = await fetch(location.href,options);
  }
  if (response.status === 404) throw new HttpError(404, 'No matching paper found. Check the DOI.');
  if (!response.ok || !response.body) throw new Error('Source unavailable');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let result = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return result + decoder.decode();
    result += decoder.decode(value, { stream: true });
    if (result.length > 3000000) { await reader.cancel(); throw new Error('Large article'); }
  }
}

export function plosAnchors(xml: string): string {
  const links: Record<string,string> = {};
  for (const match of xml.matchAll(/<(?:table-wrap|fig|supplementary-material) [^>]*?id="(pone\.\d{7}\.([gts])\d+)"[^>]*>\s*(?:<object-id[^>]*>[^<]+<\/object-id>\s*)?<label>([^<]{1,40})<\/label>/g)) {
    links[match[3]] = match[2]==='s' ? match[1] : match[1].replaceAll('.','-');
    if (Object.keys(links).length===40) break;
  }
  if (xml.includes('<ref ')) links.References='references';
  return JSON.stringify(links);
}

export async function lookup(input: string): Promise<PaperSource> {
  const doi = parseDoi(input);
  // Resolve identifiers only through fixed providers. Keep the public article link, not a copy of the paper.
  if (/^10\.1371\/journal\.pone\.\d{7}$/.test(doi)) {
    try {
      const xml = await download('https://journals.plos.org/plosone/article/file?id=' + doi + '&type=manuscript');
      const title = xml.match(/<article-title>([\s\S]*?)<\/article-title>/)?.[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      if (title && xml.includes('>' + doi + '</article-id>')) {
        const kinds: Kind[] = ['totals'];
        if (xml.includes('%')) kinds.push('numbers');
        if (xml.includes('<table-wrap ')) kinds.push('text');
        if (xml.includes('<fig ')) kinds.push('figures');
        if (xml.includes('<ref ')) kinds.push('citations');
        return { doi, title: title.slice(0, 500), source: 'https://journals.plos.org/plosone/article?id=' + doi, kinds, anchors:plosAnchors(xml) };
      }
    } catch (error) { if (error instanceof HttpError && error.status !== 404) throw error; }
  }
  try {
    const work = JSON.parse(await download('https://api.openalex.org/works/https://doi.org/' + doi)) as {
      doi: string; title: string; open_access?: { is_oa: boolean; oa_url: string }; referenced_works_count?: number;
    };
    assert(work.doi?.toLowerCase() === 'https://doi.org/' + doi && work.title, 404, 'No matching paper found.');
    const source = work.open_access?.oa_url;
    assert(work.open_access?.is_oa && source && /^https:\/\//i.test(source), 422, 'No free full text found for this DOI. Try a different open-access paper.');
    const url = new URL(source);
    assert(!url.username && !url.password, 422, 'No public article link found.');
    const kinds: Kind[] = ['totals','numbers','text','figures'];
    if (work.referenced_works_count) kinds.push('citations');
    return { doi, title: work.title.slice(0, 500), source: url.href, kinds, anchors:'{}' };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(503, 'The article index could not be reached. Please retry later or choose a pilot paper.');
  }
}
