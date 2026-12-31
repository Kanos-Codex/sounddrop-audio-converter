import { Upload } from 'lucide-react';
import type { AppView } from '../types/audio';

interface HeaderProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onAddFilesClick: () => void;
  activeQueueCount: number;
  historyCount: number;
}

export function Header({
  activeView,
  onSelectView,
  onAddFilesClick,
  activeQueueCount,
  historyCount,
}: HeaderProps) {
  const navItems: Array<{ id: AppView; label: string }> = [
    { id: 'converter', label: activeQueueCount > 0 ? `Converter (${activeQueueCount})` : 'Converter' },
    { id: 'formats', label: 'Formats' },
    { id: 'history', label: historyCount > 0 ? `History (${historyCount})` : 'History' },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-[#DDE1E6] bg-[#FFFFFF]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-2 sm:gap-8 px-3 sm:px-8">
        <a
          href="#converter"
          onClick={(e) => {
            e.preventDefault();
            onSelectView('converter');
          }}
          className="font-display text-[16px] sm:text-[17px] font-bold tracking-[-0.02em] text-[#14171C] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#C73A12]"
        >
          Sounddrop
        </a>

        <nav aria-label="Primary navigation" className="flex items-center gap-3.5 sm:gap-7">
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-4 text-[12px] sm:text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12] ${
                  isActive ? 'text-[#14171C]' : 'text-[#5A6472] hover:text-[#14171C]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#C73A12]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onAddFilesClick}
          aria-label="Add files"
          className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-md bg-[#14171C] sm:px-3.5 text-[13px] font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#2A2F38] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C73A12]"
        >
          <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Add Files</span>
        </button>
      </div>
    </header>
  );
}
