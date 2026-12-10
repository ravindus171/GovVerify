import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Landmark,
  LifeBuoy,
  MessageSquareWarning,
  MessageCircle,
  Link2,
  Building2,
  CreditCard,
  CircleAlert,
  CircleHelp,
  CircleCheck,
  RadioTower,
  ChevronDown,
} from "lucide-react";
import { HeroSection } from "./home/HeroSection";
import { HowItWorksSection } from "./home/HowItWorksSection";
import { Disclosure } from "../components/common";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";

export default function Home() {
  const { t } = useTranslation(),
    [sign, setSign] = useState("deadline");
  return (
    <>
      <HeroSection />
      <HowItWorksSection />
      <details className="home-learning">
        <summary><span>{t("readMessage")}<small>{t("sampleIntro")}</small></span><ChevronDown size={20} aria-hidden="true" /></summary>
      <section className="mx-auto w-full max-w-[1200px] px-4 py-14 sm:px-6 lg:py-24" aria-labelledby="checks-heading">
        <div className="max-w-2xl">
          <h2 id="checks-heading" className="font-display text-h2 text-ink">{t("whatWeCheckTitle")}</h2>
          <p className="mt-4 text-lg leading-relaxed text-body">{t("whatWeCheckIntro")}</p>
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {([[MessageCircle, "checkSender", "checkSenderBody"], [Link2, "checkLink", "checkLinkBody"], [Building2, "checkInstitution", "checkInstitutionBody"], [CreditCard, "checkPayment", "checkPaymentBody"]] as const).map(([Icon, title, body]) => (
            <article key={title} className="rounded-surface border border-line bg-white p-6">
              <Icon size={26} className="text-ink" aria-hidden="true" />
              <h3 className="mt-5 font-display text-h3 text-ink">{t(title)}</h3>
              <p className="mt-3 leading-relaxed text-body">{t(body)}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="bg-cream px-4 py-14 sm:px-6 lg:py-24" aria-labelledby="sample-result-heading">
        <div className="mx-auto grid w-full max-w-[1200px] gap-8 lg:grid-cols-2 lg:items-start">
          <div className="max-w-xl"><p className="text-sm font-semibold text-ink-muted">{t("fictionalExample")}</p><h2 id="sample-result-heading" className="mt-3 font-display text-h2 text-ink">{t("sampleResultTitle")}</h2><p className="mt-4 text-lg leading-relaxed text-body">{t("sampleResultIntro")}</p></div>
          <Tabs defaultValue="risk" className="rounded-tile border border-line bg-white p-6 sm:p-8">
            <TabsList aria-label={t("sampleResultTitle")} className="flex flex-wrap gap-2">
              {([['risk','high_risk'],['unknown','unverified'],['consistent','consistent']] as const).map(([value,key]) => <TabsTrigger key={value} value={value} className="min-h-11 rounded-full border border-line-strong px-4 text-sm font-semibold text-ink data-[state=active]:bg-ink data-[state=active]:text-white focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">{t(key)}</TabsTrigger>)}
            </TabsList>
            {([['risk','verdictPlainHighRisk','sampleRiskCopy',CircleAlert,'border-risk bg-risk-surface text-risk'],['unknown','verdictPlainUnverified','sampleUnknownCopy',CircleHelp,'border-caution bg-caution-surface text-caution'],['consistent','verdictPlainConsistent','sampleConsistentCopy',CircleCheck,'border-consistent bg-consistent-surface text-consistent']] as const).map(([value,title,body,Icon,style]) => <TabsContent key={value} value={value} className={`mt-6 rounded-surface border p-6 ${style}`}><Icon size={24} aria-hidden="true" /><p className="mt-3 text-sm font-semibold">{t("exampleResult")}</p><h3 className="mt-2 font-display text-h3">{t(title)}</h3><p className="mt-3 leading-relaxed">{t(body)}</p></TabsContent>)}
          </Tabs>
        </div>
      </section>
      <section className="sample-band">
        <div className="editorial-inner">
          <div>
            <MessageSquareWarning size={32} />
            <h2>{t("readMessage")}</h2>
            <p>{t("sampleIntro")}</p>
          </div>
          <div className="sample-paper" aria-live="polite">
            <small>{t("fictionalExample")}</small>
            <blockquote>
              “{t("sampleLead")}{" "}
              <mark>
                {t(sign === "deadline" ? "sampleDeadline" : "sampleLink")}
              </mark>
              ”
            </blockquote>
            <p>{t(sign === "deadline" ? "deadlineHelp" : "linkHelp")}</p>
            <div className="actions" role="group" aria-label={t("readMessage")}>
              {["deadline", "destination"].map((k) => (
                <button
                  key={k}
                  aria-pressed={sign === k}
                  className="filter-chip"
                  onClick={() => setSign(k)}
                >
                  {t(k)}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="editorial-inner mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {([['fictionMessageOne','fictionHelpOne'],['fictionMessageTwo','fictionHelpTwo'],['fictionMessageThree','fictionHelpThree']] as const).map(([message,help]) => <article key={message} className="rounded-surface border border-line bg-white p-6"><small className="font-semibold text-ink-muted">{t("fictionalExample")}</small><blockquote className="mt-3 font-display text-xl text-ink">“{t(message)}”</blockquote><p className="mt-3 leading-relaxed text-body">{t(help)}</p></article>)}
        </div>
      </section>
      </details>
      <section className="resource-band">
        <div className="editorial-inner">
          {(
            [
              [RadioTower, "radar", "radarBody", "/alerts"],
              [Landmark, "services", "serviceIntro", "/services"],
            ] as const
          ).map(([Icon, key, desc, to]) => (
            <Link key={key} to={to}>
              <Icon size={30} />
              <h2>{t(key)}</h2>
              <p>{t(desc)}</p>
              <ArrowRight size={22} />
            </Link>
          ))}
        </div>
      </section>
      <section className="emergency-callout">
        <div className="emergency-content"><LifeBuoy size={30} aria-hidden="true" />
        <div><h2>{t("emergencyTitle")}</h2><p>{t("emergencyDesc")}</p></div></div>
        <Link className="btn btn-primary" to="/emergency">{t("navHelp")} <ArrowRight size={18} aria-hidden="true" /></Link>
      </section>
      <section className="faq-band">
        <div className="editorial-inner">
          <h2>{t("faq")}</h2>
          <div>
            {[
              ["faqPrivacyQuestion", "privacyHint"],
              ["faqLimitsQuestion", "aboutLimits"],
              ["faqLanguagesQuestion", "homeLanguagesBody"],
            ].map(([q, a]) => (
              <Disclosure key={q} title={t(q)}>
                <p>{t(a)}</p>
              </Disclosure>
            ))}
          </div>
        </div>
      </section>
      <section className="trust-details" aria-labelledby="safety-heading">
        <h2 id="safety-heading">{t("safetyListTitle")}</h2><ul>{["safetyNoAccount","safetyNoSecrets","safetyNoMessages","safetyIndependent"].map(key => <li key={key}>{t(key)}</li>)}</ul>
      </section>
    </>
  );
}
