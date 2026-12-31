import { Check } from 'lucide-react';
import { AUDIO_FORMATS, type AudioFormatId } from '../shared/formats';

interface FormatsViewProps {
  selectedFormat: AudioFormatId;
  onSelectFormat: (format: AudioFormatId) => void;
}

export function FormatsView({ selectedFormat, onSelectFormat }: FormatsViewProps) {
  return (
    <section aria-labelledby="formats-heading" className="space-y-5">
      <div>
        <h1
          id="formats-heading"
          className="font-display text-[24px] font-bold tracking-[-0.02em] text-[#14171C]"
        >
          Supported audio formats
        </h1>
        <p className="mt-1 max-w-[68ch] text-[14px] text-[#4B5563]">
          Every format is encoded server-side with FFmpeg. Choose any format below to apply it immediately inside the converter.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-[#DDE1E6] bg-white">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="border-b border-[#DDE1E6] bg-[#FAFBFB] text-[12px] font-semibold text-[#4B5563]">
              <th className="px-5 py-3">Format</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Typical size</th>
              <th className="px-4 py-3">Best for</th>
              <th className="px-4 py-3">Available presets</th>
              <th className="px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EEF0F3] text-[13px]">
            {AUDIO_FORMATS.map((fmt) => {
              const isSelected = fmt.id === selectedFormat;
              return (
                <tr key={fmt.id} className="transition-colors hover:bg-[#FAFBFB]">
                  <td className="px-5 py-4 align-top">
                    <div className="font-display font-semibold text-[#14171C]">{fmt.name}</div>
                    <div className="mt-0.5 text-[12px] text-[#5A6472] max-w-[260px]">{fmt.summary}</div>
                  </td>
                  <td className="px-4 py-4 align-top text-[#4B5563] whitespace-nowrap">
                    {fmt.lossless ? 'Lossless' : 'Compressed'}
                    <span className="block font-mono text-[11px] text-[#667080]">.{fmt.extension}</span>
                  </td>
                  <td className="px-4 py-4 align-top font-mono text-[12px] text-[#14171C] tabular-nums whitespace-nowrap">
                    {fmt.typicalSizePerMinMb}
                  </td>
                  <td className="px-4 py-4 align-top text-[#4B5563]">{fmt.bestFor}</td>
                  <td className="px-4 py-4 align-top text-[12px] text-[#5A6472]">
                    {fmt.qualityPresets.map((p) => p.label).join(' · ')}
                  </td>
                  <td className="px-5 py-4 align-top text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onSelectFormat(fmt.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? 'bg-[#14171C] text-white'
                          : 'border border-[#C7CDD6] bg-white text-[#14171C] hover:border-[#C73A12] hover:text-[#C73A12]'
                      }`}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                      <span>{isSelected ? 'Selected' : `Use ${fmt.shortLabel}`}</span>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
