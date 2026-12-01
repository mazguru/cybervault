import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

interface SortableTableHeaderProps<T extends string> {
  label: string;
  sortBy: T;
  ascendingValue: T;
  descendingValue: T;
  onSortChange: (value: T) => void;
  className?: string;
}

export function SortableTableHeader<T extends string>({
  label,
  sortBy,
  ascendingValue,
  descendingValue,
  onSortChange,
  className = '',
}: SortableTableHeaderProps<T>) {
  const isAscending = sortBy === ascendingValue;
  const isDescending = sortBy === descendingValue;
  const Icon = isAscending ? ArrowUp : isDescending ? ArrowDown : ArrowUpDown;

  return (
    <th aria-sort={isAscending ? 'ascending' : isDescending ? 'descending' : 'none'} className={className}>
      <button
        type="button"
        onClick={() => onSortChange(isAscending ? descendingValue : ascendingValue)}
        className="inline-flex items-center gap-1 text-left hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:text-blue-400"
        aria-label={`Urutkan berdasarkan ${label}`}
      >
        <span>{label}</span>
        <Icon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${isAscending || isDescending ? 'text-blue-600 dark:text-blue-400' : 'opacity-60'}`} />
      </button>
    </th>
  );
}
