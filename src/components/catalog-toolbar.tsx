"use client";

import { Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

type CatalogToolbarProps = {
  categories: { name: string; slug: string }[];
  initialSearch: string;
  initialCategory: string;
  initialSort: string;
};

const SORTS = [
  { value: "featured", label: "Featured first" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "newest", label: "Newest arrivals" },
];

export function CatalogToolbar({
  categories,
  initialSearch,
  initialCategory,
  initialSort,
}: CatalogToolbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState(initialSearch);

  function navigate(next: { search?: string; category?: string; sort?: string }) {
    const merged = {
      search: next.search ?? initialSearch,
      category: next.category ?? initialCategory,
      sort: next.sort ?? initialSort,
    };
    const params = new URLSearchParams();
    if (merged.search.trim()) params.set("search", merged.search.trim());
    if (merged.category) params.set("category", merged.category);
    if (merged.sort && merged.sort !== "featured") params.set("sort", merged.sort);
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function onSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate({ search });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <form onSubmit={onSearchSubmit} className="relative flex-1" role="search">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft/60"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search the shelf — try “ceramic” or “linen”"
            aria-label="Search products"
            maxLength={80}
            className="field-input h-12 rounded-full pl-11 pr-24"
          />
          <button
            type="submit"
            className="focus-ring absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-ink px-4 py-2 text-xs font-bold text-cream transition hover:bg-moss"
          >
            Search
          </button>
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                navigate({ search: "" });
              }}
              aria-label="Clear search"
              className="absolute right-24 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-ink-soft hover:bg-paper"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </form>

        <label className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
          <span className="sr-only sm:not-sr-only">Sort</span>
          <select
            value={initialSort}
            onChange={(event) => navigate({ sort: event.target.value })}
            className="field-input h-12 w-full rounded-full pr-8 sm:w-52"
            aria-label="Sort products"
          >
            {SORTS.map((sort) => (
              <option key={sort.value} value={sort.value}>
                {sort.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        <button
          type="button"
          onClick={() => navigate({ category: "" })}
          aria-pressed={!initialCategory}
          className={`focus-ring rounded-full px-4 py-2 text-sm font-bold transition ${
            !initialCategory
              ? "bg-ink text-cream"
              : "border border-line bg-cream text-ink-soft hover:border-ink/30 hover:text-ink"
          }`}
        >
          All goods
        </button>
        {categories.map((category) => {
          const active = initialCategory === category.slug;
          return (
            <button
              key={category.slug}
              type="button"
              onClick={() => navigate({ category: category.slug })}
              aria-pressed={active}
              className={`focus-ring rounded-full px-4 py-2 text-sm font-bold transition ${
                active
                  ? "bg-ink text-cream"
                  : "border border-line bg-cream text-ink-soft hover:border-ink/30 hover:text-ink"
              }`}
            >
              {category.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
