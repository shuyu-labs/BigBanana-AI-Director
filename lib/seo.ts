type MetaAttribute = 'name' | 'property';

export interface DocumentSeoConfig {
  title: string;
  description: string;
  robots: string;
  canonical: string;
  ogTitle?: string;
  ogDescription?: string;
  ogUrl?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterUrl?: string;
}

const upsertMeta = (attribute: MetaAttribute, key: string, content: string): void => {
  if (typeof document === 'undefined') return;

  let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(attribute, key);
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', content);
};

const upsertLink = (rel: string, href: string): void => {
  if (typeof document === 'undefined') return;

  let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', rel);
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
};

export const applyDocumentSeo = (config: DocumentSeoConfig): void => {
  if (typeof document === 'undefined') return;

  document.title = config.title;
  upsertMeta('name', 'title', config.title);
  upsertMeta('name', 'description', config.description);
  upsertMeta('name', 'robots', config.robots);
  upsertMeta('property', 'og:title', config.ogTitle || config.title);
  upsertMeta('property', 'og:description', config.ogDescription || config.description);
  upsertMeta('property', 'og:url', config.ogUrl || config.canonical);
  upsertMeta('name', 'twitter:title', config.twitterTitle || config.ogTitle || config.title);
  upsertMeta('name', 'twitter:description', config.twitterDescription || config.ogDescription || config.description);
  upsertMeta('name', 'twitter:url', config.twitterUrl || config.ogUrl || config.canonical);
  upsertLink('canonical', config.canonical);
};
