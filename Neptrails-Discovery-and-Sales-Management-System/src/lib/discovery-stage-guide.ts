import { LEGACY_DISCOVERY_STATUSES } from "./discovery-workflow";
import { z } from "zod";

// Authored call prompts, not analytics or hotel data. A persisted guide always
// takes precedence, including an intentionally empty guide.
export const STAGE_QUESTIONS = {
  DISCOVERED: [
    "What property have we discovered, and which source supports it?",
    "Are its name and location accurate?",
    "Who is the owner or person responsible for listing decisions?",
    "What is the best contact number and time to reach them?",
    "What would be a useful next conversation?",
  ],
  VERIFICATION_CONTACT: [
    "Are the property details and owner contacts correct?",
    "What feedback and behaviour did the owner share?",
    "Who can verify the property information?",
    "Which channel does the owner prefer for contact?",
    "Is a follow-up useful, and when?",
  ],
  OWNERSHIP_CLAIM: [
    "Has a claim link or guide been shared, and through which channel?",
    "Has ownership been manually confirmed, or would a follow-up help?",
    "Who is authorized to manage this property?",
    "Would a how-to guide or video help?",
    "What support does the owner need with the claim?",
  ],
  MAKING_BOOKABLE: [
    "What listing information, pricing and availability have been discussed?",
    "What setup follow-up is useful? Has bookable readiness been manually confirmed?",
    "Which booking requirements have been discussed?",
    "Who will maintain the listing information?",
    "What information still needs the owner’s confirmation?",
  ],
} as const;

export const LEGACY_GUIDE_STAGES = LEGACY_DISCOVERY_STATUSES;
const currentStageSchema = z.enum(Object.keys(STAGE_QUESTIONS) as [keyof typeof STAGE_QUESTIONS, ...(keyof typeof STAGE_QUESTIONS)[]]);
export const stageSchema = z.union([currentStageSchema, z.enum(LEGACY_GUIDE_STAGES)]);
export type GuideStage = z.infer<typeof stageSchema>;
export type CurrentGuideStage = keyof typeof STAGE_QUESTIONS;
export const CURRENT_GUIDE_STAGES = Object.keys(STAGE_QUESTIONS) as CurrentGuideStage[];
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

export function isCurrentGuideStage(stage: GuideStage): stage is CurrentGuideStage {
  return Object.prototype.hasOwnProperty.call(STAGE_QUESTIONS, stage);
}

export function defaultStageQuestions(stage: GuideStage): GuideQuestion[] {
  if (!isCurrentGuideStage(stage)) return [];
  return STAGE_QUESTIONS[stage].map((text, index) => ({ id: `${stage.toLowerCase()}-${index + 1}`, text }));
}
