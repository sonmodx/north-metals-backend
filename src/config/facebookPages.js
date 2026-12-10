function getFacebookPages() {
  const pages = [];

  // Support Page 1 (legacy environment variables)
  const page1 = {
    id: process.env.FACEBOOK_PAGE_ID,
    accessToken: process.env.FACEBOOK_PAGE_ACCESS_TOKEN,
    name: process.env.FACEBOOK_PAGE_NAME || "Facebook Page 1",
  };

  if (page1.id && page1.accessToken) {
    pages.push(page1);
  }

  // Support Page 2, 3, 4, ...
  for (let i = 2; i <= 20; i++) {
    const page = {
      id: process.env[`FACEBOOK_PAGE_${i}_ID`],
      accessToken: process.env[`FACEBOOK_PAGE_${i}_ACCESS_TOKEN`],
      name: process.env[`FACEBOOK_PAGE_${i}_NAME`] || `Facebook Page ${i}`,
    };

    if (page.id && page.accessToken) {
      pages.push(page);
    }
  }

  return pages;
}

export function getFacebookPageById(pageId) {
  const page = getFacebookPages().find((page) => page.id === pageId);

  if (!page) {
    throw new Error(`Facebook Page configuration not found: ${pageId}`);
  }

  return page;
}

export function getFacebookPageList() {
  return getFacebookPages().map(({ id, name }) => ({
    id,
    name,
  }));
}

export function getDefaultFacebookPage() {
  const pages = getFacebookPages();

  if (!pages.length) {
    throw new Error("No Facebook Page configured");
  }

  return pages[0];
}
