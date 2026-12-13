"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  Link2,
  LoaderCircle,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { ProductStatus } from "@/generated/prisma/enums";
import {
  createProductAction,
  updateProductAction,
} from "@/features/catalog/actions/catalog-actions";
import {
  BEDSHEET_SIZES,
  COMMON_COLOURS,
  COMMON_MATERIALS,
  COMMON_PATTERNS,
  slugify,
  suggestVariantSku,
} from "@/features/catalog/constants";
import type { CategoryDTO, ProductDTO } from "@/features/catalog/types";

interface EditableImage {
  id?: string;
  url: string;
  altText: string;
}

interface EditableVariant {
  id?: string;
  size: string;
  colour: string;
  sku: string;
  skuEdited: boolean;
  price: string;
  compareAtPrice: string;
  stockOnHand: string;
  isActive: boolean;
}

interface ProductEditorModalProps {
  product: ProductDTO | null;
  categories: CategoryDTO[];
  storageMode: "s3" | "local";
  onClose: () => void;
  onSaved: (product: ProductDTO) => void;
}

function makeBlankVariant(slugOrName: string, index: number): EditableVariant {
  const defaultSize = BEDSHEET_SIZES[index % BEDSHEET_SIZES.length] ?? "Queen";
  const defaultColour = "Ivory";
  return {
    size: defaultSize,
    colour: defaultColour,
    sku: suggestVariantSku(slugOrName || "SHEET", defaultSize, defaultColour),
    skuEdited: false,
    price: "",
    compareAtPrice: "",
    stockOnHand: "0",
    isActive: true,
  };
}

export function ProductEditorModal({
  product,
  categories,
  storageMode,
  onClose,
  onSaved,
}: ProductEditorModalProps) {
  const isEditing = Boolean(product);
  const availableCategories = categories.filter(
    (category) => category.isActive || category.id === product?.categoryId
  );

  const [name, setName] = useState(product?.name ?? "");
  const [slug, setSlug] = useState(product?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(Boolean(product));
  const [categoryId, setCategoryId] = useState(
    product?.categoryId ?? availableCategories[0]?.id ?? ""
  );
  const [status, setStatus] = useState<ProductStatus>(product?.status ?? "DRAFT");
  const [isFeatured, setIsFeatured] = useState(product?.isFeatured ?? false);
  const [material, setMaterial] = useState(product?.material ?? "Cotton Sateen");
  const [pattern, setPattern] = useState(product?.pattern ?? "Solid");
  const [threadCount, setThreadCount] = useState(
    product?.threadCount !== null && product?.threadCount !== undefined
      ? String(product.threadCount)
      : ""
  );
  const [description, setDescription] = useState(product?.description ?? "");

  const [images, setImages] = useState<EditableImage[]>(
    product?.images.map((img) => ({ id: img.id, url: img.url, altText: img.altText })) ?? []
  );
  const [manualImageUrl, setManualImageUrl] = useState("");
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [variants, setVariants] = useState<EditableVariant[]>(
    product?.variants.length
      ? product.variants.map((variant) => ({
          id: variant.id,
          size: variant.size,
          colour: variant.colour,
          sku: variant.sku,
          skuEdited: true,
          price: String(variant.price),
          compareAtPrice:
            variant.compareAtPrice !== null ? String(variant.compareAtPrice) : "",
          stockOnHand: String(variant.stockOnHand),
          isActive: variant.isActive,
        }))
      : [makeBlankVariant(product?.slug ?? "sheet", 2)]
  );

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function updateName(nextName: string) {
    setName(nextName);
    const nextSlug = slugEdited ? slug : slugify(nextName);
    if (!slugEdited) {
      setSlug(nextSlug);
    }
    setVariants((current) =>
      current.map((variant) =>
        variant.skuEdited
          ? variant
          : {
              ...variant,
              sku: suggestVariantSku(nextSlug || nextName, variant.size, variant.colour),
            }
      )
    );
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    event.target.value = "";
    setUploadError(null);

    if (images.length + files.length > 10) {
      setUploadError("A product can have at most 10 images.");
      return;
    }

    setUploadingImages(true);
    const uploaded: EditableImage[] = [];

    try {
      for (const file of files) {
        const body = new FormData();
        body.append("file", file);

        const response = await fetch("/api/admin/uploads", {
          method: "POST",
          body,
        });

        const payload = (await response.json().catch(() => ({}))) as {
          url?: string;
          error?: string;
        };

        if (!response.ok || !payload.url) {
          setUploadError(payload.error ?? `Failed to upload ${file.name}.`);
          break;
        }

        const baseAlt =
          name.trim() ||
          file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() ||
          "Bedsheet product photo";

        uploaded.push({
          url: payload.url,
          altText: `${baseAlt} — view ${images.length + uploaded.length + 1}`,
        });
      }

      if (uploaded.length > 0) {
        setImages((current) => [...current, ...uploaded]);
      }
    } catch {
      setUploadError("Network error while uploading image.");
    } finally {
      setUploadingImages(false);
    }
  }

  function addManualImage() {
    const trimmed = manualImageUrl.trim();
    if (!trimmed) return;
    setUploadError(null);
    if (images.length >= 10) {
      setUploadError("A product can have at most 10 images.");
      return;
    }
    setImages((current) => [
      ...current,
      {
        url: trimmed,
        altText: name.trim() ? `${name.trim()} — view ${current.length + 1}` : "Bedsheet photo",
      },
    ]);
    setManualImageUrl("");
  }

  function moveImage(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    setImages((current) => {
      const copy = [...current];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function removeImage(index: number) {
    setImages((current) => current.filter((_, idx) => idx !== index));
  }

  function updateVariant(index: number, patch: Partial<EditableVariant>) {
    setVariants((current) =>
      current.map((variant, idx) => {
        if (idx !== index) return variant;
        const next = { ...variant, ...patch };
        if (!next.skuEdited && (patch.size !== undefined || patch.colour !== undefined)) {
          next.sku = suggestVariantSku(slug || name || "SHEET", next.size, next.colour);
        }
        return next;
      })
    );
  }

  function addVariant() {
    setVariants((current) => [...current, makeBlankVariant(slug || name || "SHEET", current.length)]);
  }

  function removeVariant(index: number) {
    if (variants.length <= 1) return;
    setVariants((current) => current.filter((_, idx) => idx !== index));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});

    const parsedThreadCount = threadCount.trim() ? Number(threadCount.trim()) : null;

    const payload = {
      name: name.trim(),
      slug: (slug || slugify(name)).trim(),
      categoryId,
      description: description.trim(),
      material: material.trim(),
      threadCount: parsedThreadCount,
      pattern: pattern.trim() || null,
      status,
      isFeatured,
      images: images.map((img, index) => ({
        id: img.id,
        url: img.url.trim(),
        altText: img.altText.trim(),
        position: index,
      })),
      variants: variants.map((variant) => ({
        id: variant.id,
        sku: variant.sku.trim(),
        size: variant.size.trim(),
        colour: variant.colour.trim(),
        price: Number(variant.price),
        compareAtPrice: variant.compareAtPrice.trim()
          ? Number(variant.compareAtPrice.trim())
          : null,
        stockOnHand: Number(variant.stockOnHand),
        isActive: variant.isActive,
      })),
    };

    const result = isEditing && product
      ? await updateProductAction(product.id, payload)
      : await createProductAction(payload);

    setSaving(false);

    if (!result.ok) {
      setFormError(result.error);
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }

    onSaved(result.data);
  }

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <section
        className="product-dialog product-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="editor-dialog-title"
      >
        <div className="dialog-heading">
          <div>
            <div className="section-kicker">
              {isEditing ? "EDIT PIECE" : "NEW COLLECTION ENTRY"}
            </div>
            <h2 id="editor-dialog-title">{isEditing ? product?.name : "Add a bedsheet product"}</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            onClick={onClose}
            disabled={saving}
          >
            <X size={18} />
          </button>
        </div>

        <form className="catalog-form" onSubmit={handleSubmit}>
          {formError && (
            <div className="form-alert" role="alert">
              {formError}
            </div>
          )}

          <div className="editor-section">
            <div className="editor-section-head">
              <h3>Details &amp; fabric</h3>
              <span className="storage-badge">
                Media: {storageMode === "s3" ? "S3 / R2 object storage" : "Local dev fallback"}
              </span>
            </div>

            <div className="form-row">
              <label className="field-group">
                <span>Product name</span>
                <input
                  value={name}
                  onChange={(event) => updateName(event.target.value)}
                  placeholder="e.g. The Serein Sateen Set"
                  required
                  autoFocus
                />
                {fieldErrors.name && <small className="field-error">{fieldErrors.name}</small>}
              </label>

              <label className="field-group">
                <span>URL slug</span>
                <input
                  value={slug}
                  onChange={(event) => {
                    setSlugEdited(true);
                    setSlug(slugify(event.target.value));
                  }}
                  placeholder="the-serein-sateen-set"
                  required
                />
                {fieldErrors.slug && <small className="field-error">{fieldErrors.slug}</small>}
              </label>
            </div>

            <div className="form-row three-col">
              <label className="field-group">
                <span>Category</span>
                <select
                  value={categoryId}
                  onChange={(event) => setCategoryId(event.target.value)}
                  required
                >
                  <option value="" disabled>
                    Select category
                  </option>
                  {availableCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                      {!category.isActive ? " (Hidden)" : ""}
                    </option>
                  ))}
                </select>
                {fieldErrors.categoryId && (
                  <small className="field-error">{fieldErrors.categoryId}</small>
                )}
              </label>

              <label className="field-group">
                <span>Status</span>
                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value as ProductStatus)}
                >
                  <option value="DRAFT">Draft (Private)</option>
                  <option value="ACTIVE">Published (Active)</option>
                  <option value="ARCHIVED">Archived</option>
                </select>
                {fieldErrors.status && <small className="field-error">{fieldErrors.status}</small>}
              </label>

              <label className="checkbox-card">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(event) => setIsFeatured(event.target.checked)}
                />
                <span>Feature on home page</span>
              </label>
            </div>

            <div className="form-row three-col">
              <label className="field-group">
                <span>Material / fabric</span>
                <input
                  list="material-presets"
                  value={material}
                  onChange={(event) => setMaterial(event.target.value)}
                  placeholder="Cotton Sateen"
                  required
                />
                <datalist id="material-presets">
                  {COMMON_MATERIALS.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
                {fieldErrors.material && (
                  <small className="field-error">{fieldErrors.material}</small>
                )}
              </label>

              <label className="field-group">
                <span>Design / pattern</span>
                <input
                  list="pattern-presets"
                  value={pattern}
                  onChange={(event) => setPattern(event.target.value)}
                  placeholder="Solid"
                />
                <datalist id="pattern-presets">
                  {COMMON_PATTERNS.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
                {fieldErrors.pattern && (
                  <small className="field-error">{fieldErrors.pattern}</small>
                )}
              </label>

              <label className="field-group">
                <span>Thread count (optional)</span>
                <input
                  type="number"
                  min={60}
                  max={2000}
                  step={1}
                  value={threadCount}
                  onChange={(event) => setThreadCount(event.target.value)}
                  placeholder="e.g. 300"
                />
                {fieldErrors.threadCount && (
                  <small className="field-error">{fieldErrors.threadCount}</small>
                )}
              </label>
            </div>

            <label className="field-group">
              <span>Description &amp; weave notes</span>
              <textarea
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Describe fabric feel, weave, included pillow covers, and care guidance…"
                required
              />
              {fieldErrors.description && (
                <small className="field-error">{fieldErrors.description}</small>
              )}
            </label>
          </div>

          <div className="editor-section">
            <div className="editor-section-head">
              <div>
                <h3>Product images ({images.length}/10)</h3>
                <p className="editor-hint">
                  First image is the cover. Reorder with arrows and add clear alt text for each photo.
                </p>
              </div>
              <label className="secondary-button compact-button upload-trigger">
                {uploadingImages ? (
                  <>
                    <LoaderCircle size={14} className="auth-spinner" /> Uploading…
                  </>
                ) : (
                  <>
                    <Upload size={14} /> Upload photos
                  </>
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  multiple
                  disabled={uploadingImages}
                  onChange={handleFileSelect}
                  hidden
                />
              </label>
            </div>

            <div className="url-attach-row">
              <div className="url-input-wrap">
                <Link2 size={14} />
                <input
                  type="url"
                  value={manualImageUrl}
                  onChange={(event) => setManualImageUrl(event.target.value)}
                  placeholder="Or paste an https:// image URL…"
                />
              </div>
              <button
                type="button"
                className="secondary-button compact-button"
                onClick={addManualImage}
              >
                <ImagePlus size={14} /> Attach URL
              </button>
            </div>

            {(uploadError || fieldErrors.images) && (
              <div className="form-alert" role="alert">
                {uploadError ?? fieldErrors.images}
              </div>
            )}

            {images.length > 0 ? (
              <div className="image-grid-editor">
                {images.map((image, index) => (
                  <div key={`${image.url}-${index}`} className="image-card-editor">
                    <div className="image-preview-frame">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={image.url} alt={image.altText || `Product preview ${index + 1}`} />
                      {index === 0 && <span className="cover-badge">Cover</span>}
                    </div>
                    <input
                      value={image.altText}
                      onChange={(event) =>
                        setImages((current) =>
                          current.map((item, idx) =>
                            idx === index ? { ...item, altText: event.target.value } : item
                          )
                        )
                      }
                      placeholder="Describe this photo (alt text)"
                      aria-label={`Alt text for image ${index + 1}`}
                    />
                    {fieldErrors[`images.${index}.altText`] && (
                      <small className="field-error">
                        {fieldErrors[`images.${index}.altText`]}
                      </small>
                    )}
                    {fieldErrors[`images.${index}.url`] && (
                      <small className="field-error">{fieldErrors[`images.${index}.url`]}</small>
                    )}
                    <div className="image-card-actions">
                      <button
                        type="button"
                        className="icon-button small-icon-button"
                        aria-label="Move image left"
                        disabled={index === 0}
                        onClick={() => moveImage(index, -1)}
                      >
                        <ArrowLeft size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-button small-icon-button"
                        aria-label="Move image right"
                        disabled={index === images.length - 1}
                        onClick={() => moveImage(index, 1)}
                      >
                        <ArrowRight size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-button small-icon-button danger-icon-button"
                        aria-label="Remove image"
                        onClick={() => removeImage(index)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-images-box">
                No images attached yet. Drafts can be saved without photos; publishing requires at least one image.
              </div>
            )}
          </div>

          <div className="editor-section">
            <div className="editor-section-head">
              <div>
                <h3>Size &amp; colour variants ({variants.length})</h3>
                <p className="editor-hint">
                  Each variant has its own SKU, INR price, and opening stock count.
                </p>
              </div>
              <button
                type="button"
                className="secondary-button compact-button"
                onClick={addVariant}
              >
                <Plus size={14} /> Add variant
              </button>
            </div>

            {fieldErrors.variants && (
              <div className="form-alert" role="alert">
                {fieldErrors.variants}
              </div>
            )}

            <div className="variants-list">
              {variants.map((variant, index) => (
                <div key={variant.id ?? `new-${index}`} className="variant-row-card">
                  <div className="variant-row-grid">
                    <label className="field-group">
                      <span>Size</span>
                      <input
                        list="bedsheet-sizes"
                        value={variant.size}
                        onChange={(event) => updateVariant(index, { size: event.target.value })}
                        placeholder="Queen"
                        required
                      />
                      {fieldErrors[`variants.${index}.size`] && (
                        <small className="field-error">
                          {fieldErrors[`variants.${index}.size`]}
                        </small>
                      )}
                    </label>

                    <label className="field-group">
                      <span>Colour</span>
                      <input
                        list="bedsheet-colours"
                        value={variant.colour}
                        onChange={(event) => updateVariant(index, { colour: event.target.value })}
                        placeholder="Ivory"
                        required
                      />
                      {fieldErrors[`variants.${index}.colour`] && (
                        <small className="field-error">
                          {fieldErrors[`variants.${index}.colour`]}
                        </small>
                      )}
                    </label>

                    <label className="field-group">
                      <span>SKU</span>
                      <div className="sku-input-wrap">
                        <input
                          value={variant.sku}
                          onChange={(event) =>
                            updateVariant(index, { sku: event.target.value, skuEdited: true })
                          }
                          placeholder="ML-SEREIN-QN-IVR"
                          required
                        />
                        <button
                          type="button"
                          className="sku-auto-btn"
                          title="Auto-suggest SKU"
                          onClick={() =>
                            updateVariant(index, {
                              sku: suggestVariantSku(
                                slug || name || "SHEET",
                                variant.size,
                                variant.colour
                              ),
                              skuEdited: false,
                            })
                          }
                        >
                          <RefreshCw size={12} />
                        </button>
                      </div>
                      {fieldErrors[`variants.${index}.sku`] && (
                        <small className="field-error">
                          {fieldErrors[`variants.${index}.sku`]}
                        </small>
                      )}
                    </label>

                    <label className="field-group">
                      <span>Price (₹)</span>
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        value={variant.price}
                        onChange={(event) => updateVariant(index, { price: event.target.value })}
                        placeholder="4290"
                        required
                      />
                      {fieldErrors[`variants.${index}.price`] && (
                        <small className="field-error">
                          {fieldErrors[`variants.${index}.price`]}
                        </small>
                      )}
                    </label>

                    <label className="field-group">
                      <span>Compare at (₹)</span>
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        value={variant.compareAtPrice}
                        onChange={(event) =>
                          updateVariant(index, { compareAtPrice: event.target.value })
                        }
                        placeholder="Optional"
                      />
                      {fieldErrors[`variants.${index}.compareAtPrice`] && (
                        <small className="field-error">
                          {fieldErrors[`variants.${index}.compareAtPrice`]}
                        </small>
                      )}
                    </label>

                    <label className="field-group">
                      <span>Stock</span>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={variant.stockOnHand}
                        onChange={(event) =>
                          updateVariant(index, { stockOnHand: event.target.value })
                        }
                        required
                      />
                      {fieldErrors[`variants.${index}.stockOnHand`] && (
                        <small className="field-error">
                          {fieldErrors[`variants.${index}.stockOnHand`]}
                        </small>
                      )}
                    </label>
                  </div>

                  <div className="variant-row-footer">
                    <label className="inline-checkbox">
                      <input
                        type="checkbox"
                        checked={variant.isActive}
                        onChange={(event) =>
                          updateVariant(index, { isActive: event.target.checked })
                        }
                      />
                      <span>Active variant</span>
                    </label>

                    {variants.length > 1 && (
                      <button
                        type="button"
                        className="text-danger-button"
                        onClick={() => removeVariant(index)}
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <datalist id="bedsheet-sizes">
              {BEDSHEET_SIZES.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
            <datalist id="bedsheet-colours">
              {COMMON_COLOURS.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </div>

          <div className="dialog-actions sticky-dialog-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={saving || uploadingImages}>
              {saving ? (
                <>
                  <LoaderCircle size={15} className="auth-spinner" /> Saving product…
                </>
              ) : isEditing ? (
                "Save changes"
              ) : (
                "Create product"
              )}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
