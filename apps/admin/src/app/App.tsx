import { Navigate, Route, Routes } from "react-router-dom";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Foundation />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function Foundation() {
  return (
    <main className="min-h-screen grid place-items-center px-6">
      <section className="w-full max-w-xl rounded-xl border border-slate-800 bg-slate-900/70 p-8 shadow-2xl">
        <div className="mb-5 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 font-extrabold text-slate-950">ET</div>
          <div>
            <p className="text-sm font-semibold tracking-wide text-cyan-300">EARNTAKA</p>
            <p className="text-xs text-slate-400">Administration workspace</p>
          </div>
        </div>
        <h1 className="text-2xl font-bold text-white">Admin foundation initialized</h1>
        <p className="mt-3 leading-7 text-slate-400">
          The React, Vite, TypeScript and Tailwind application scaffold is ready.
          The dashboard has intentionally not been built yet.
        </p>
        <div className="mt-6 rounded-lg border border-indigo-400/20 bg-indigo-400/5 p-4 text-sm text-indigo-100">
          Next: connect secure admin authentication, enforce TOTP MFA and role checks,
          then build the dashboard after the foundation review.
        </div>
      </section>
    </main>
  );
}
