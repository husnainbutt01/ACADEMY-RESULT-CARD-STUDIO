import { ArrowLeft, ArrowRight, FileSpreadsheet, ScanLine, Sparkles } from 'lucide-react';

interface Method2ComingSoonProps {
  onBackToDashboard: () => void;
  onOpenMethod1: () => void;
}

export function Method2ComingSoon({
  onBackToDashboard,
  onOpenMethod1,
}: Method2ComingSoonProps) {
  return (
    <div className="max-w-3xl mx-auto py-4 space-y-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBackToDashboard}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Dashboard
        </button>
      </div>

      <div
        className="rounded-3xl p-8 sm:p-10 text-white shadow-lg"
        style={{
          background: 'linear-gradient(135deg, #7be84b 0%, #39d24a 52%, #08b93a 100%)',
        }}
      >
        <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mb-5">
          <Sparkles className="w-7 h-7 text-white" />
        </div>
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight mb-2">
          Generate Result — Method 2 (Coming Soon)
        </h2>
        <p className="text-sm sm:text-base text-white/95 max-w-xl leading-relaxed">
          Jald hi is method ke zariye aap Excel sheets direct upload karke ya register ki photo scan karke poori class ke result cards seconds mein bana sakenge.
        </p>

        <div className="mt-7 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onOpenMethod1}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-emerald-900 bg-white rounded-xl hover:bg-emerald-50 transition-colors"
          >
            Open Method 1 (Live Now)
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-3">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">Excel / CSV Bulk Import</h3>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Excel marksheet upload karte hi tamaam students ke naam, roll number aur marks khud-ba-khud set ho jayenge.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center mb-3">
            <ScanLine className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">Quick Register Template</h3>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Alag-alag exam layouts aur board-style result card designs ek click par generate honge.
          </p>
        </div>
      </div>
    </div>
  );
}
