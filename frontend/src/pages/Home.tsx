import { HeroSection } from "./home/HeroSection";
import { HowItWorksSection } from "./home/HowItWorksSection";
import { CitizenResourcesSection } from "./home/CitizenResourcesSection";
import { EmergencyHelpSection } from "./home/EmergencyHelpSection";

export default function Home() {
  return (
    <>
      <HeroSection />
      <HowItWorksSection />
      <CitizenResourcesSection />
      <EmergencyHelpSection />
    </>
  );
}
