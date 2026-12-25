import type { Metadata } from "next";
import WaitlistForm from "@/components/WaitlistForm";
import { Container, Eyebrow } from "@/components/primitives";
import { loadSeats } from "@/lib/seats";
import { pricing } from "@/content/course";

export const metadata: Metadata = {
  title: "Join the Founding Cohort Waitlist",
  description:
    "Join the priority list for the founding Cash Flow Mastery cohort. You’ll receive the dates and payment link before enrolment opens publicly.",
  alternates: { canonical: "/waitlist" },
};

export const dynamic = "force-dynamic";

export default async function WaitlistPage() {
  const { seats, known } = await loadSeats();

  return (
    <div className="band-sand bg-paper-200">
      <Container width="default" className="py-16 sm:py-24">
        <div className="mx-auto max-w-2xl text-center">
          <Eyebrow className="mb-6">
            {!known
              ? "Founding cohort"
              : seats.soldOut
              ? "This cohort is full"
              : `${seats.remaining} of ${pricing.cohortCapacity} places remain`}
          </Eyebrow>
          <h1 className="font-display text-[2.5rem] leading-[1.12] tracking-[-0.025em] text-balance text-ink-900 sm:text-5xl">
            Join the Founding Cohort Waitlist
          </h1>
          <p className="mx-auto mt-7 max-w-xl text-lg leading-relaxed text-pretty text-ink-400">
            {seats.soldOut
              ? "All places in the founding cohort have been taken. Leave your details and you will be offered a place in the next one before it is announced publicly."
              : "Join the priority list for the founding Cash Flow Mastery cohort. You’ll receive the dates and payment link before enrolment opens publicly."}
          </p>
        </div>

        <div className="mx-auto mt-12 max-w-2xl">
          <WaitlistForm />
        </div>
      </Container>
    </div>
  );
}
