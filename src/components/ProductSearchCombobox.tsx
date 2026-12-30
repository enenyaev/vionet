"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  filterProductsByCode,
  filterProductsByName,
  findProductByExactCode,
  findProductByExactName,
  type ProductSearchItem,
} from "@/lib/product-search";

export function ProductSearchCombobox({
  label,
  field,
  products,
  selected,
  placeholder,
  onSelect,
}: {
  label: string;
  field: "code" | "name";
  products: ProductSearchItem[];
  selected: ProductSearchItem | null;
  placeholder: string;
  onSelect: (product: ProductSearchItem) => void;
}) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const selectedText = selected ? selected[field] : "";
  const [query, setQuery] = useState(selectedText);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [typed, setTyped] = useState(false);

  useEffect(() => {
    setQuery(selectedText);
    setTyped(false);
  }, [selectedText]);

  const matches = useMemo(() => {
    const needle = typed ? query : "";
    return field === "code"
      ? filterProductsByCode(products, needle)
      : filterProductsByName(products, needle);
  }, [field, products, query, typed]);

  useEffect(() => {
    setActive(0);
  }, [query, open, field]);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  function choose(product: ProductSearchItem) {
    onSelect(product);
    setQuery(product[field]);
    setTyped(false);
    setOpen(false);
  }

  function commitTypedValue() {
    const exact =
      field === "code"
        ? findProductByExactCode(products, query)
        : findProductByExactName(products, query);
    if (exact) {
      choose(exact);
      return;
    }
    if (matches[active]) {
      choose(matches[active]);
      return;
    }
    setQuery(selectedText);
    setTyped(false);
    setOpen(false);
  }

  return (
    <div className="combo" ref={wrapRef}>
      <label>
        {label}
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setTyped(true);
            setQuery(event.target.value);
            setOpen(true);
          }}
          onBlur={() => {
            window.setTimeout(() => {
              if (!wrapRef.current?.contains(document.activeElement)) {
                setOpen(false);
                if (typed) commitTypedValue();
                else setQuery(selectedText);
              }
            }, 120);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              setActive((index) => Math.min(index + 1, Math.max(matches.length - 1, 0)));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
              setActive((index) => Math.max(index - 1, 0));
            } else if (event.key === "Enter") {
              event.preventDefault();
              commitTypedValue();
            } else if (event.key === "Escape") {
              event.preventDefault();
              setQuery(selectedText);
              setTyped(false);
              setOpen(false);
            }
          }}
        />
      </label>
      {open ? (
        <ul className="combo-list" id={listId} role="listbox">
          {matches.length === 0 ? (
            <li className="combo-empty muted">Ничего не найдено</li>
          ) : (
            matches.map((product, index) => (
              <li key={product.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={index === active}
                  className={`combo-option${index === active ? " is-active" : ""}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(product)}
                >
                  <span className="font-bold">{field === "code" ? product.code : product.name}</span>
                  <span className="muted text-xs">
                    {field === "code" ? product.name : product.code}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
