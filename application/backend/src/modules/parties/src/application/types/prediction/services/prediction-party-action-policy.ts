import { Injectable } from '@nestjs/common';
import { ChoiceSubmissionPartyActionPolicy } from '../../shared/services/choice-submission-party-action-policy.js';

@Injectable()
export class PredictionPartyActionPolicy extends ChoiceSubmissionPartyActionPolicy {}
