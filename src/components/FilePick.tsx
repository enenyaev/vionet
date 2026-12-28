"use client";

import { useState } from "react";

export function FilePick({
  name,
  accept,
  multiple,
}: {
  name: string;
  accept?: string;
  multiple?: boolean;
}) {
  const [label, setLabel] = useState(multiple ? "Файлы не выбраны" : "Файл не выбран");
  return (
    <label className="flex flex-wrap items-center gap-3 cursor-pointer">
      <span className="btn btn-secondary">{multiple ? "Выбрать файлы" : "Выбрать файл"}</span>
      <span className="muted text-sm">{label}</span>
      <input
        className="sr-only"
        type="file"
        name={name}
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          setLabel(files.length ? files.map((f) => f.name).join(", ") : multiple ? "Файлы не выбраны" : "Файл не выбран");
        }}
      />
    </label>
  );
}
