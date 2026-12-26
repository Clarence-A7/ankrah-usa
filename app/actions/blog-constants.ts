// Shared helpers/types for the public blog. Kept out of blog-posts.ts because
// that is a "use server" module, which may only export async functions (not
// sync helpers like slugify).

// Turn a title (or a hand-typed slug) into a URL-safe slug:
// "Reach Stackers 101!" -> "reach-stackers-101".
export function slugify(input: string): string {
  const s = (input || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 200)
    .replace(/-+$/g, "");
  return s || "post";
}
