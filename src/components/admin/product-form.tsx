"use client";

import { ArrowLeft, ImagePlus, Loader2, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";

export type ProductFormValues = {
  name: string;
  slug: string;
  sku: string;
  description: string;
  price: string;
  categoryId: string;
  imageUrl: string;
  active: boolean;
  featured: boolean;
  stock: string;
};

type ProductFormProps = {
  mode: "create" | "edit";
  productId?: string;
  categories: { id: string; name: string }[];
  initial: ProductFormValues;
};

type FieldErrors = Record<string, string[] | undefined>;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

export function ProductForm({ mode, productId, categories, initial }: ProductFormProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<ProductFormValues>(initial);
  const [slugTouched, setSlugTouched] = useState(mode === "edit");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  function update<K extends keyof ProductFormValues>(key: K, value: ProductFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setSavedMessage(null);
    if (fieldErrors[key]) {
      setFieldErrors((current) => ({ ...current, [key]: undefined }));
    }
  }

  function onNameChange(value: string) {
    setValues((current) => ({
      ...current,
      name: value,
      slug: slugTouched ? current.slug : slugify(value),
    }));
    if (fieldErrors.name) setFieldErrors((current) => ({ ...current, name: undefined }));
  }

  async function onFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploadError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("Images must be 3 MB or smaller.");
      return;
    }
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/admin/uploads", { method: "POST", body });
      const data = (await response.json().catch(() => null)) as
        | { url?: string; error?: string }
        | null;
      if (!response.ok || !data?.url) {
        setUploadError(data?.error ?? "Upload failed. Try a PNG, JPEG or WebP image.");
        return;
      }
      update("imageUrl", data.url);
    } catch {
      setUploadError("Network error while uploading. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFormError(null);
    setSavedMessage(null);
    setFieldErrors({});

    const payload: Record<string, unknown> = {
      name: values.name,
      slug: values.slug,
      sku: values.sku,
      description: values.description,
      price: values.price,
      categoryId: values.categoryId,
      imageUrl: values.imageUrl,
      active: values.active,
      featured: values.featured,
    };
    if (mode === "create") payload.stock = values.stock;

    try {
      const response = await fetch(
        mode === "create" ? "/api/admin/products" : `/api/admin/products/${productId}`,
        {
          method: mode === "create" ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = (await response.json().catch(() => null)) as
        | { product?: { id: string }; error?: string; fieldErrors?: FieldErrors }
        | null;
      if (!response.ok || !data?.product) {
        setFormError(data?.error ?? "Could not save the product.");
        if (data?.fieldErrors) setFieldErrors(data.fieldErrors);
        setPending(false);
        return;
      }
      if (mode === "create") {
        router.push(`/admin/products/${data.product.id}`);
        router.refresh();
        return;
      }
      setSavedMessage("Changes saved.");
      setPending(false);
      router.refresh();
    } catch {
      setFormError("Network error. Please try again.");
      setPending(false);
    }
  }

  const err = (key: keyof ProductFormValues) => fieldErrors[key]?.[0];

  return (
    <form onSubmit={onSubmit} className="mt-8 grid gap-6 xl:grid-cols-12" noValidate>
      <div className="space-y-6 xl:col-span-8">
        {formError && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
            {formError}
          </div>
        )}
        {savedMessage && (
          <div role="status" className="rounded-2xl border border-success/30 bg-sage/60 px-4 py-3 text-sm font-semibold text-moss-deep">
            {savedMessage}
          </div>
        )}

        <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6">
          <h2 className="font-display text-xl font-semibold tracking-tight">Basics</h2>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="product-name" className="field-label">Name</label>
              <input
                id="product-name"
                value={values.name}
                onChange={(event) => onNameChange(event.target.value)}
                maxLength={120}
                disabled={pending}
                className="field-input"
                placeholder="Stoneware Pour-Over Set"
                aria-invalid={Boolean(err("name"))}
              />
              {err("name") && <p className="field-error">{err("name")}</p>}
            </div>

            <div>
              <label htmlFor="product-slug" className="field-label">Slug</label>
              <input
                id="product-slug"
                value={values.slug}
                onChange={(event) => {
                  setSlugTouched(true);
                  update("slug", slugify(event.target.value));
                }}
                maxLength={80}
                disabled={pending}
                className="field-input font-mono text-sm"
                placeholder="stoneware-pour-over-set"
                aria-invalid={Boolean(err("slug"))}
              />
              <p className="mt-1.5 text-xs text-ink-soft">Storefront URL: /products/{values.slug || "…"}</p>
              {err("slug") && <p className="field-error">{err("slug")}</p>}
            </div>

            <div>
              <label htmlFor="product-sku" className="field-label">SKU</label>
              <input
                id="product-sku"
                value={values.sku}
                onChange={(event) => update("sku", event.target.value.toUpperCase())}
                maxLength={24}
                disabled={pending}
                className="field-input font-mono text-sm"
                placeholder="SK-KIT-001"
                aria-invalid={Boolean(err("sku"))}
              />
              {err("sku") && <p className="field-error">{err("sku")}</p>}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="product-description" className="field-label">Description</label>
              <textarea
                id="product-description"
                value={values.description}
                onChange={(event) => update("description", event.target.value)}
                maxLength={2000}
                rows={5}
                disabled={pending}
                className="field-input resize-y leading-relaxed"
                placeholder="What it is, what it's made of, why someone would love it."
                aria-invalid={Boolean(err("description"))}
              />
              {err("description") && <p className="field-error">{err("description")}</p>}
            </div>
          </div>
        </section>

        <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6">
          <h2 className="font-display text-xl font-semibold tracking-tight">Pricing &amp; category</h2>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="product-price" className="field-label">Price (USD)</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-ink-soft">$</span>
                <input
                  id="product-price"
                  value={values.price}
                  onChange={(event) => update("price", event.target.value)}
                  inputMode="decimal"
                  disabled={pending}
                  className="field-input pl-7"
                  placeholder="48.00"
                  aria-invalid={Boolean(err("price"))}
                />
              </div>
              <p className="mt-1.5 text-xs text-ink-soft">Stored as integer cents on the server.</p>
              {err("price") && <p className="field-error">{err("price")}</p>}
            </div>

            <div>
              <label htmlFor="product-category" className="field-label">Category</label>
              <select
                id="product-category"
                value={values.categoryId}
                onChange={(event) => update("categoryId", event.target.value)}
                disabled={pending}
                className="field-input"
                aria-invalid={Boolean(err("categoryId"))}
              >
                <option value="" disabled>Choose a category</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
              </select>
              {err("categoryId") && <p className="field-error">{err("categoryId")}</p>}
            </div>

            {mode === "create" && (
              <div>
                <label htmlFor="product-stock" className="field-label">Opening stock</label>
                <input
                  id="product-stock"
                  value={values.stock}
                  onChange={(event) => update("stock", event.target.value.replace(/[^\d]/g, ""))}
                  inputMode="numeric"
                  disabled={pending}
                  className="field-input"
                  placeholder="20"
                  aria-invalid={Boolean(err("stock"))}
                />
                <p className="mt-1.5 text-xs text-ink-soft">You can adjust stock later from the edit page.</p>
                {err("stock") && <p className="field-error">{err("stock")}</p>}
              </div>
            )}
          </div>
        </section>
      </div>

      <div className="space-y-6 xl:col-span-4">
        <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6">
          <h2 className="font-display text-xl font-semibold tracking-tight">Image</h2>
          <div className="mt-4 overflow-hidden rounded-2xl border border-line/80 bg-paper">
            {values.imageUrl ? (
              // Admin preview of a bundled illustration or validated upload.
              <img src={values.imageUrl} alt="Product preview" className="aspect-[4/3] w-full object-cover" />
            ) : (
              <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 text-ink-soft">
                <ImagePlus className="h-8 w-8" aria-hidden="true" />
                <span className="text-xs font-semibold">No image yet</span>
              </div>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={onFileSelected}
            aria-label="Upload product image"
          />
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || pending}
              className="btn-ghost focus-ring px-4 py-2 text-xs"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Uploading…
                </>
              ) : (
                <>
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {values.imageUrl ? "Replace image" : "Upload image"}
                </>
              )}
            </button>
            {values.imageUrl && (
              <button
                type="button"
                onClick={() => update("imageUrl", "")}
                disabled={uploading || pending}
                className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-line px-4 py-2 text-xs font-bold text-ink-soft transition hover:border-clay hover:text-clay"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Remove
              </button>
            )}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-ink-soft">
            PNG, JPEG or WebP up to 3 MB. SVG and HTML are rejected; uploads are stored under a random key.
          </p>
          {uploadError && <p className="field-error">{uploadError}</p>}
          {err("imageUrl") && <p className="field-error">{err("imageUrl")}</p>}
        </section>

        <section className="rounded-[1.5rem] border border-line/80 bg-cream p-6">
          <h2 className="font-display text-xl font-semibold tracking-tight">Visibility</h2>
          <div className="mt-4 space-y-3">
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line/70 bg-paper/50 px-4 py-3">
              <input
                type="checkbox"
                checked={values.active}
                onChange={(event) => update("active", event.target.checked)}
                disabled={pending}
                className="mt-0.5 h-4 w-4 accent-[#c85a38]"
              />
              <span>
                <span className="block text-sm font-bold">Active</span>
                <span className="mt-0.5 block text-xs text-ink-soft">Visible and purchasable on the storefront.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line/70 bg-paper/50 px-4 py-3">
              <input
                type="checkbox"
                checked={values.featured}
                onChange={(event) => update("featured", event.target.checked)}
                disabled={pending}
                className="mt-0.5 h-4 w-4 accent-[#c85a38]"
              />
              <span>
                <span className="block text-sm font-bold">Featured</span>
                <span className="mt-0.5 block text-xs text-ink-soft">Highlighted on the home page and sorted first.</span>
              </span>
            </label>
          </div>
        </section>

        <div className="flex flex-col gap-2.5">
          <button type="submit" disabled={pending || uploading} className="btn-primary focus-ring h-12 w-full">
            {pending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Saving…
              </>
            ) : (
              <>
                <Save className="h-4 w-4" aria-hidden="true" />
                {mode === "create" ? "Create product" : "Save changes"}
              </>
            )}
          </button>
          <Link
            href="/admin/products"
            className="focus-ring inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold text-ink-soft transition hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to products
          </Link>
        </div>
      </div>
    </form>
  );
}
