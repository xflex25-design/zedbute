import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface WizardStep {
  id: number;
  shortTitle: string;
  title: string;
  subtitle: string;
  label: string;
}

export const UPLOAD_WIZARD_STEPS: WizardStep[] = [
  { id: 1, shortTitle: "Artist", title: "Artist details", subtitle: "Enter your performing name and credits.", label: "Artist" },
  { id: 2, shortTitle: "Release", title: "Release details", subtitle: "Add your title, genre, and copyright.", label: "Release" },
  { id: 3, shortTitle: "Media", title: "Audio & artwork", subtitle: "Upload cover artwork and master audio files.", label: "Media" },
  { id: 4, shortTitle: "Stores", title: "Distribution stores", subtitle: "Choose where your music should be delivered.", label: "Stores" },
  { id: 5, shortTitle: "Submit", title: "Review & submit", subtitle: "Confirm your details and submit your release.", label: "Review" },
];

interface UploadWizardStepperProps {
  currentStep: number;
  completedSteps: number[];
  stepErrors?: Record<number, number>;
  stepAttempted?: Record<number, boolean>;
  onStepSelect: (step: number) => void;
}

export function UploadWizardStepper({
  currentStep,
  completedSteps,
  stepErrors,
  stepAttempted,
  onStepSelect,
}: UploadWizardStepperProps) {
  return (
    <div className="py-3 border-b border-neutral-200 dark:border-neutral-800">
      <div className="flex items-start justify-between max-w-xl mx-auto px-1">
        {UPLOAD_WIZARD_STEPS.map((step, index) => {
          const isCurrent = step.id === currentStep;
          const errorCount = stepErrors?.[step.id] || 0;
          const hasStepErrors = Boolean(stepAttempted?.[step.id]) && errorCount > 0;
          const isDone = (completedSteps.includes(step.id) || step.id < currentStep) && !hasStepErrors;
          const isLast = index === UPLOAD_WIZARD_STEPS.length - 1;

          return (
            <div key={step.id} className={cn("flex items-start flex-1", isLast && "flex-none")}>
              <div
                className="flex flex-col items-center group cursor-pointer shrink-0"
                onClick={() => onStepSelect(step.id)}
              >
                <button
                  type="button"
                  aria-label={`Step ${step.id}: ${step.label}`}
                  aria-current={isCurrent ? "step" : undefined}
                  className={cn(
                    "h-7 w-7 rounded-full text-xs font-semibold flex items-center justify-center transition-colors focus:outline-none border",
                    hasStepErrors
                      ? "bg-red-600 text-white border-red-600"
                      : isCurrent || isDone
                        ? "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white"
                        : "bg-neutral-200 text-neutral-500 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700"
                  )}
                >
                  {hasStepErrors ? "!" : isDone ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : step.id}
                </button>
                <span
                  className={cn(
                    "mt-1.5 text-[11px] sm:text-xs tracking-tight text-center",
                    isCurrent || isDone
                      ? "text-black dark:text-white font-medium"
                      : "text-neutral-500 dark:text-neutral-400 font-normal"
                  )}
                >
                  {step.label}
                </span>
              </div>

              {!isLast && (
                <div className="flex-1 h-7 flex items-center mx-1.5 sm:mx-3">
                  <div className="w-full h-px bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                    <div
                      className={cn(
                        "h-full transition-all duration-300 bg-black dark:bg-white",
                        step.id < currentStep ? "w-full" : "w-0"
                      )}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
