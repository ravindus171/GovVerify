import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Landmark,
  LifeBuoy,
  MessageSquareWarning,
  MessageCircle,
  CircleAlert,
  CircleHelp,
  CircleCheck,
  RadioTower,
  ShieldCheck,
  UserRound,
  LockKeyhole,
  MessageSquareOff,
  ListChecks,
  BookOpenCheck,
  FileSearch,
  Globe2,
  ChevronRight,
} from "lucide-react";
import { HeroSection } from "./home/HeroSection";
import { HowItWorksSection } from "./home/HowItWorksSection";
import { Disclosure } from "../components/common";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../components/ui/tabs";

export default function Home() {
  const { t } = useTranslation();
  return (
    <>
      <HeroSection />
      <HowItWorksSection />
      
      <section
        className="home-checks"
        aria-labelledby="checks-heading"
      >
        <div className="home-section-inner">
          <div className="home-section-heading">
            <h2 id="checks-heading">
              {t("whatWeCheckTitle")}
            </h2>

            <p className="capability-statement">
              {t("homeWhyStatement")}
            </p>

            <p>{t("homeWhyIntro")}</p>
          </div>

          <div className="home-checks-grid">
            {(
              [
                [
                  MessageCircle,
                  ["checkSender", "checkLink"],
                  ["checkSenderBody", "checkLinkBody"],
                ],
                [
                  ListChecks,
                  ["homeProcedure"],
                  [
                    "homeProcedureBody",
                    "checkInstitutionBody",
                    "checkPaymentBody",
                  ],
                ],
                [
                  FileSearch,
                  ["homeAdaptive"],
                  ["homeAdaptiveBody"],
                ],
                [
                  BookOpenCheck,
                  ["homeEvidence"],
                  ["homeEvidenceBody"],
                ],
              ] as const
            ).map(([Icon, titles, descriptions]) => (
              <article
                key={titles[0]}
                className="home-check-card"
              >
                <div className="capability-icon">
                  <Icon
                    size={24}
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                </div>

                <div className="capability-copy">
                  <h3>
                    {titles.map((key) => t(key)).join(" / ")}
                  </h3>

                  {descriptions.map((key) => (
                    <p key={key}>{t(key)}</p>
                  ))}
                </div>
              </article>
            ))}
          </div>

          <div className="capability-footer">
            <div className="capability-language">
              <Globe2 size={22} aria-hidden="true" />

              <div>
                <h3>{t("homeLanguages")}</h3>
                <p>{t("homeLanguagesBody")}</p>
              </div>
            </div>

            <Link className="capability-link" to="/about">
              {t("homeUnderstand")}
              <ChevronRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
      <section className="home-result-section" aria-labelledby="sample-result-heading"
      >
        <div className="home-section-inner home-result-grid">
          <div className="max-w-xl"><p className="text-sm font-semibold text-ink-muted">{t("fictionalExample")}</p><h2 id="sample-result-heading" className="mt-3 font-display text-h2 text-ink">{t("sampleResultTitle")}</h2><p className="mt-4 text-lg leading-relaxed text-body">{t("sampleResultIntro")}</p></div>
          <Tabs defaultValue="risk" className="rounded-tile border border-line bg-white p-6 sm:p-8">
            <TabsList aria-label={t("sampleResultTitle")} className="flex flex-wrap gap-2">
              {([['risk','high_risk'],['unknown','unverified'],['consistent','consistent']] as const).map(([value,key]) => <TabsTrigger key={value} value={value} className="min-h-11 rounded-full border border-line-strong px-4 text-sm font-semibold text-ink data-[state=active]:bg-ink data-[state=active]:text-white focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">{t(key)}</TabsTrigger>)}
            </TabsList>
            {([['risk','verdictPlainHighRisk','sampleRiskCopy',CircleAlert,'border-risk bg-risk-surface text-risk'],['unknown','verdictPlainUnverified','sampleUnknownCopy',CircleHelp,'border-caution bg-caution-surface text-caution'],['consistent','verdictPlainConsistent','sampleConsistentCopy',CircleCheck,'border-consistent bg-consistent-surface text-consistent']] as const).map(([value,title,body,Icon,style]) => <TabsContent key={value} value={value} className={`mt-6 rounded-surface border p-6 ${style}`}><Icon size={24} aria-hidden="true" /><p className="mt-3 text-sm font-semibold">{t("exampleResult")}</p><h3 className="mt-2 font-display text-h3">{t(title)}</h3><p className="mt-3 leading-relaxed">{t(body)}</p></TabsContent>)}
          </Tabs>
        </div>
      </section>
      <section
        className="home-warning-section"
        aria-labelledby="warning-heading"
      >
        <div className="home-section-inner">
          <div className="home-section-heading">
            <MessageSquareWarning
              size={28}
              className="warning-heading-icon"
              aria-hidden="true"
            />
            <h2 id="warning-heading">
              {t("readMessage")}
            </h2>
            <p>{t("sampleIntro")}</p>
          </div>

          <div className="home-warning-grid">
            {(
              [
                ["fictionMessageOne", "fictionHelpOne"],
                ["fictionMessageTwo", "fictionHelpTwo"],
                ["fictionMessageThree", "fictionHelpThree"],
              ] as const
            ).map(([message, help], index) => (
              <article
                key={message}
                className="home-warning-card"
              >
                <div className="warning-card-top">
                  <span className="warning-number">
                    0{index + 1}
                  </span>
                  <small>{t("fictionalExample")}</small>
                </div>

                <blockquote>
                  “{t(message)}”
                </blockquote>

                <p>{t(help)}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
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
      <section
        className="trust-details"
        aria-labelledby="safety-heading"
      >
        <div className="trust-heading">
          <ShieldCheck size={28} aria-hidden="true" />

          <h2 id="safety-heading">
            {t("safetyListTitle")}
          </h2>
        </div>

        <ul className="trust-grid">
          {(
            [
              [UserRound, "safetyNoAccount"],
              [LockKeyhole, "safetyNoSecrets"],
              [MessageSquareOff, "safetyNoMessages"],
              [Landmark, "safetyIndependent"],
            ] as const
          ).map(([Icon, key]) => (
            <li key={key} className="trust-item">
              <div className="trust-icon">
                <Icon size={20} aria-hidden="true" />
              </div>

              <p>{t(key)}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
