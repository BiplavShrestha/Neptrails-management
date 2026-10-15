import { z } from "zod";

// Authored call prompts, not analytics or hotel data. A persisted guide always
// takes precedence, including an intentionally empty guide.
export const STAGE_QUESTIONS = {
  DISCOVERED: [
    "Is this the correct hotel name and location?",
    "Who is the owner or person responsible for listing and booking decisions?",
    "What is the best phone number and time to reach that person?",
    "May we contact them to discuss onboarding the hotel?",
  ],
  VERIFIED: ["Who should we contact about onboarding?", "What is their preferred number and contact time?"],
  PUBLISHED: ["Who makes onboarding decisions for this hotel?", "May we discuss the hotel’s onboarding options with them?"],
  CONTACTED: [
    "Am I speaking with the person who decides about onboarding?",
    "How does the hotel currently receive and manage bookings?",
    "Would you like to hear more about listing the hotel?",
    "What questions or concerns would you like us to address?",
    "What should our next step be, and when should we follow up?",
  ],
  FOLLOW_UP: [
    "Have you had a chance to consider our previous discussion?",
    "What information or support do you still need?",
    "Is anything preventing you from moving forward?",
    "What is the agreed next action and follow-up date?",
  ],
  INTERESTED: [
    "Which onboarding benefits are most useful to your hotel?",
    "Who will approve the onboarding and provide the hotel details?",
    "Are there any requirements or concerns we should resolve first?",
    "When would you like to start onboarding?",
  ],
  OWNERSHIP_REQUESTED: [
    "Who is requesting ownership, and what is their role at the hotel?",
    "What information can confirm their authority to manage the hotel?",
    "Which contact details should be used for the ownership review?",
    "Is any information still missing before the request can be reviewed?",
  ],
  OWNERSHIP_TAKEN: [
    "Are the owner’s name and contact details correct?",
    "Who will be our main contact during onboarding?",
    "Who will provide room details, rates, policies, and photos?",
    "What onboarding date can we agree on?",
  ],
  ONBOARDING: [
    "Are the hotel description, location, amenities, and photos complete?",
    "Have room types, rates, availability, and policies been confirmed?",
    "Who will manage booking enquiries and keep information up to date?",
    "What is still outstanding before the hotel can be marked Listed?",
  ],
  LISTED: [
    "Has the hotel reviewed and approved its listing information?",
    "Are rates, availability, and booking policies up to date?",
    "Who will receive and respond to booking enquiries?",
    "Is anything preventing the hotel from being marked Bookable?",
  ],
  BOOKABLE: [
    "Are the hotel’s availability and rates still accurate?",
    "Is the booking contact able to respond to enquiries?",
    "Are there any booking or operational issues we should help resolve?",
    "When should we next check in with the hotel?",
  ],
  NOT_INTERESTED: [
    "What is the main reason onboarding is not suitable at this time?",
    "Is there anything that would change that decision?",
    "Would you prefer no further contact, or may we follow up later?",
  ],
  UNREACHABLE: [
    "Is the contact number correct and still in use?",
    "Is there an alternative contact person or number?",
    "What time or communication method should we try next?",
  ],
  REMOVAL_REQUESTED: [
    "Who requested removal, and are they authorized to make that request?",
    "What is the reason and scope of the removal request?",
    "Is any clarification needed before the request is completed?",
  ],
  REMOVED: ["Has the removal request been completed as agreed?", "Should further contact stop, or is a follow-up requested?"],
  INVALID: ["What makes this hotel record invalid?", "Can the information be corrected, and what evidence is available?"],
  DUPLICATE: ["Which existing hotel record is the correct one?", "Is there any unique contact or source information that should be preserved?"],
} as const;

export const stageSchema = z.enum(Object.keys(STAGE_QUESTIONS) as [keyof typeof STAGE_QUESTIONS, ...(keyof typeof STAGE_QUESTIONS)[]]);
export type GuideStage = z.infer<typeof stageSchema>;
export const MAX_STAGE_QUESTIONS = 50;
export const MAX_QUESTION_LENGTH = 1_000;
const questionId = z.string().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/);
const prompt = z.string().trim().min(1).max(MAX_QUESTION_LENGTH);
const version = z.number().int().nonnegative().max(2_000_000_000);
export const stageGuideCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), expectedVersion: version, text: prompt }).strict(),
  z.object({ action: z.literal("edit"), expectedVersion: version, id: questionId, text: prompt }).strict(),
  z.object({ action: z.literal("delete"), expectedVersion: version, id: questionId }).strict(),
  z.object({ action: z.literal("restore"), expectedVersion: version, id: questionId }).strict(),
]);
export type StageGuideCommand = z.infer<typeof stageGuideCommandSchema>;
export type GuideQuestion = { id: string; text: string };
export type StageGuideResponse = {
  stage: GuideStage;
  version: number;
  questions: GuideQuestion[];
  deletedQuestions: Array<GuideQuestion & { undoUntil: string; recoverUntil: string; canRestore: boolean }>;
  canEdit: boolean;
};

export function defaultStageQuestions(stage: GuideStage): GuideQuestion[] {
  return STAGE_QUESTIONS[stage].map((text, index) => ({ id: `${stage.toLowerCase()}-${index + 1}`, text }));
}
