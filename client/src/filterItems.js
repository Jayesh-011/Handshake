// Keeps the endpoints or decisions that contain every word of the search text.
export function filterItems(items, search) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(({ method = '', path = '', title = '', text = '' }) => {
    const content = `${method} ${path} ${title} ${text}`.toLowerCase();
    return words.every((word) => content.includes(word));
  });
}
