import { Search } from 'lucide-react';

export interface TableSortOption {
  value: string;
  label: string;
}

interface TableControlsProps {
  query: string;
  onQueryChange: (value: string) => void;
  sortBy: string;
  onSortChange: (value: string) => void;
  sortOptions: TableSortOption[];
  placeholder: string;
}

export function TableControls({
  query,
  onQueryChange,
  sortBy,
  onSortChange,
  sortOptions,
  placeholder,
}: TableControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative min-w-48 flex-1 sm:max-w-sm">
        <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        />
      </label>
      <label className="sr-only">
        Urutkan tabel
        <select
          value={sortBy}
          onChange={(event) => onSortChange(event.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          {sortOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
