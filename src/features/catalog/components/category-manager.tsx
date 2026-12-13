"use client";

import { useState, type FormEvent } from "react";
import { Check, Edit3, FolderPlus, LoaderCircle, Sparkles, X } from "lucide-react";
import {
  saveCategoryAction,
  seedStarterCategoriesAction,
  toggleCategoryActiveAction,
} from "@/features/catalog/actions/catalog-actions";
import { slugify } from "@/features/catalog/constants";
import type { CategoryDTO } from "@/features/catalog/types";

interface CategoryManagerProps {
  categories: CategoryDTO[];
  onRefresh: () => void;
}

export function CategoryManager({
  categories,
  onRefresh,
}: CategoryManagerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function resetForm() {
    setEditingId(null);
    setName("");
    setSlug("");
    setSlugEdited(false);
    setDescription("");
    setSortOrder(String(categories.length + 1));
    setIsActive(true);
    setError(null);
    setFieldErrors({});
  }

  function startEdit(category: CategoryDTO) {
    setEditingId(category.id);
    setName(category.name);
    setSlug(category.slug);
    setSlugEdited(true);
    setDescription(category.description ?? "");
    setSortOrder(String(category.sortOrder));
    setIsActive(category.isActive);
    setError(null);
    setFieldErrors({});
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setFieldErrors({});

    const parsedOrder = Number.parseInt(sortOrder, 10);
    const result = await saveCategoryAction({
      id: editingId ?? undefined,
      name: name.trim(),
      slug: (slug || slugify(name)).trim(),
      description: description.trim() || null,
      sortOrder: Number.isNaN(parsedOrder) ? 0 : parsedOrder,
      isActive,
    });

    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }

    onRefresh();
    resetForm();
  }

  async function handleToggleActive(category: CategoryDTO) {
    setError(null);
    const result = await toggleCategoryActiveAction(category.id, !category.isActive);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    onRefresh();
  }

  async function handleSeedStarters() {
    setSeeding(true);
    setError(null);
    const result = await seedStarterCategoriesAction();
    setSeeding(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    onRefresh();
  }

  return (
    <div className="catalog-two-col">
      <section className="panel category-list-panel">
        <div className="panel-heading">
          <div>
            <div className="section-kicker">COLLECTION STRUCTURE</div>
            <h2>Categories ({categories.length})</h2>
          </div>
          <button
            type="button"
            className="secondary-button compact-button"
            onClick={handleSeedStarters}
            disabled={seeding}
          >
            {seeding ? <LoaderCircle size={14} className="auth-spinner" /> : <Sparkles size={14} />}
            Load starters
          </button>
        </div>

        <div className="table-scroll">
          <table className="product-table">
            <thead>
              <tr>
                <th>CATEGORY</th>
                <th>SORT</th>
                <th>PRODUCTS</th>
                <th>STATUS</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {categories.map((category) => (
                <tr key={category.id}>
                  <td>
                    <div className="product-meta">
                      <strong>{category.name}</strong>
                      <small>
                        /{category.slug}
                        {category.description ? ` · ${category.description}` : ""}
                      </small>
                    </div>
                  </td>
                  <td>
                    <span className="mobile-cell-label">Sort</span>
                    {category.sortOrder}
                  </td>
                  <td>
                    <span className="mobile-cell-label">Products</span>
                    {category.productCount}
                  </td>
                  <td>
                    <span className="mobile-cell-label">Status</span>
                    <button
                      type="button"
                      className={`status-pill status-toggle ${
                        category.isActive ? "status-in-stock" : "status-out-of-stock"
                      }`}
                      onClick={() => handleToggleActive(category)}
                      title="Toggle active status"
                    >
                      <i />
                      {category.isActive ? "Active" : "Hidden"}
                    </button>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="icon-button row-more"
                      aria-label={`Edit ${category.name}`}
                      onClick={() => startEdit(category)}
                    >
                      <Edit3 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {categories.length === 0 && (
            <div className="empty-search">
              No categories yet. Add one on the right or click &ldquo;Load starters&rdquo;.
            </div>
          )}
        </div>
      </section>

      <section className="panel category-form-panel">
        <div className="panel-heading">
          <div>
            <div className="section-kicker">{editingId ? "EDIT CATEGORY" : "NEW CATEGORY"}</div>
            <h2>{editingId ? "Update category" : "Add a category"}</h2>
          </div>
          {editingId && (
            <button
              type="button"
              className="icon-button"
              aria-label="Cancel edit"
              onClick={resetForm}
            >
              <X size={16} />
            </button>
          )}
        </div>

        <form className="catalog-form" onSubmit={handleSubmit}>
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}

          <label className="field-group">
            <span>Category name</span>
            <input
              value={name}
              onChange={(event) => {
                const nextName = event.target.value;
                setName(nextName);
                if (!slugEdited) {
                  setSlug(slugify(nextName));
                }
              }}
              placeholder="e.g. Cotton Percale"
              required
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
              placeholder="cotton-percale"
              required
            />
            {fieldErrors.slug && <small className="field-error">{fieldErrors.slug}</small>}
          </label>

          <label className="field-group">
            <span>Description</span>
            <textarea
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Crisp, cool weave made for warm Indian nights."
            />
            {fieldErrors.description && (
              <small className="field-error">{fieldErrors.description}</small>
            )}
          </label>

          <div className="form-row">
            <label className="field-group">
              <span>Sort order</span>
              <input
                type="number"
                min={0}
                value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value)}
              />
              {fieldErrors.sortOrder && (
                <small className="field-error">{fieldErrors.sortOrder}</small>
              )}
            </label>

            <label className="checkbox-card">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(event) => setIsActive(event.target.checked)}
              />
              <span>Visible in catalog</span>
            </label>
          </div>

          <div className="dialog-actions">
            {editingId && (
              <button type="button" className="secondary-button" onClick={resetForm}>
                Cancel
              </button>
            )}
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? (
                <>
                  <LoaderCircle size={15} className="auth-spinner" /> Saving…
                </>
              ) : editingId ? (
                <>
                  <Check size={15} /> Save changes
                </>
              ) : (
                <>
                  <FolderPlus size={15} /> Create category
                </>
              )}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
