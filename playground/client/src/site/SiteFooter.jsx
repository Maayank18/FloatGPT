import { useSiteMode } from './siteMode';

const MAIL = 'floatgpt.official@gmail.com';

export function SiteFooter() {
  const { creative } = useSiteMode();
  return (
    <footer className={`mt-10 border-t pt-6 text-center ${creative ? 'border-[#141414]/15' : 'border-card-border'}`}>
      <p className={`text-[11px] font-semibold uppercase tracking-wider ${creative ? 'text-[#6b6860]' : 'text-text-muted'}`}>For any enquiry</p>
      <a
        href={`mailto:${MAIL}`}
        className={`mt-2 inline-block text-[15px] font-semibold underline underline-offset-4 ${creative ? 'text-[#141414] decoration-[#141414]/30 hover:text-[#ff5a1f]' : 'text-text-primary decoration-card-border hover:text-accent'}`}
      >
        {MAIL}
      </a>
      <p className={`mx-auto mt-2 max-w-md text-[13px] leading-relaxed ${creative ? 'text-[#3c3a36]' : 'text-text-secondary'}`}>
        Write with a question, to connect, or to know more.
      </p>
    </footer>
  );
}
