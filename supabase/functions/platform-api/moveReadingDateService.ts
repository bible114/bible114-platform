import { PlatformError } from "../_shared/errors.ts";
import { resolveReadingDate } from "./moveReadingDateCore.ts";
import { getDaysPerCycle } from "./readCore.ts";
import {
  canonicalIdentity,
  DEFAULT_DEPENDENCIES,
  isContention,
  MAX_TRANSACTION_ATTEMPTS,
  normalizeRosters,
  normalizeUser,
  type ReadingPosition,
  type RestartReadingDependencies,
  type RestartReadingIdentity,
  type RestartRosterDocument,
  type RestartUserDocument,
  rollbackQuietly,
  samePosition,
  type ServiceAccess,
} from "./restartReadingService.ts";

export type MoveReadingDateInput = ReadingPosition & { dateOffset: number };

export type MoveReadingDateResponse = {
  status: "moved" | "positionMismatch";
  position: ReadingPosition;
  dayOffset: number;
};

const executeMove = async (
  service: ServiceAccess,
  uid: string,
  input: MoveReadingDateInput,
  dependencies: RestartReadingDependencies,
): Promise<MoveReadingDateResponse> => {
  const transaction = await dependencies.beginTransaction(
    service.token,
    service.projectId,
  );
  const userPath = `users/${uid}`;
  try {
    const [userDocument, rosterDocuments] = await Promise.all([
      dependencies.getDocument<RestartUserDocument>(
        service.token,
        service.projectId,
        userPath,
        { transaction },
      ),
      dependencies.runCollectionGroupQuery<RestartRosterDocument>(
        service.token,
        service.projectId,
        "roster",
        "uid",
        uid,
        { limit: 4, transaction },
      ),
    ]);
    if (!userDocument) throw new PlatformError("NOT_FOUND");
    if (userDocument.data.isDeleted === true) {
      throw new PlatformError("FORBIDDEN");
    }
    const user = normalizeUser(uid, userDocument.data);
    const rosters = normalizeRosters(uid, rosterDocuments, user);
    const current: ReadingPosition = {
      cycle: user.readCount,
      day: user.currentDay,
      readingEpoch: user.readingEpoch,
    };
    if (!samePosition(input, current)) {
      await rollbackQuietly(dependencies, service, transaction);
      return {
        status: "positionMismatch",
        position: current,
        dayOffset: user.dayOffset,
      };
    }

    const target = resolveReadingDate(
      user.currentDay,
      user.dayOffset,
      input.dateOffset,
      getDaysPerCycle((userDocument.data as { planId?: unknown }).planId),
    );
    const now = dependencies.now();
    const dayMoves = target.currentDay !== user.currentDay;
    // Day가 바뀌면 재시작처럼 epoch를 올려, 이미 읽은 Day로 돌아가도 읽기·퀴즈
    // 기록이 겹치지 않게 한다. 오늘 받은 보상 표식은 남겨 중복 지급을 막는다.
    const position: ReadingPosition = {
      ...current,
      day: target.currentDay,
      readingEpoch: user.readingEpoch + (dayMoves ? 1 : 0),
    };
    const userUpdate = {
      dayOffset: target.dayOffset,
      updatedAt: now,
      ...(dayMoves
        ? {
          currentDay: position.day,
          readingEpoch: position.readingEpoch,
          quizDate: null,
          quizAttempts: 0,
          quizSolved: false,
          quizSkipped: false,
          quizKey: null,
          quizRewardDate: user.quizRewardDate,
          quizRewardAmount: user.quizRewardAmount,
        }
        : {}),
    };
    const rosterUpdate = { currentDay: position.day, updatedAt: now };
    await dependencies.commitWrites(
      service.token,
      service.projectId,
      [
        dependencies.updateWrite(service.projectId, userPath, userUpdate, {
          updateMask: Object.keys(userUpdate),
          exists: true,
        }),
        ...(dayMoves
          ? rosters.map((roster) =>
            dependencies.updateWrite(
              service.projectId,
              `churches/${roster.orgId}/roster/${uid}`,
              rosterUpdate,
              { updateMask: Object.keys(rosterUpdate), exists: true },
            )
          )
          : []),
      ],
      { transaction },
    );
    return { status: "moved", position, dayOffset: target.dayOffset };
  } catch (error) {
    await rollbackQuietly(dependencies, service, transaction);
    throw error;
  }
};

export const moveReadingDate = async (
  service: ServiceAccess,
  identity: RestartReadingIdentity,
  input: MoveReadingDateInput,
  overrides: Partial<RestartReadingDependencies> = {},
): Promise<MoveReadingDateResponse> => {
  const uid = canonicalIdentity(identity);
  const dependencies = { ...DEFAULT_DEPENDENCIES, ...overrides };
  for (let attempt = 1;; attempt += 1) {
    try {
      return await executeMove(service, uid, input, dependencies);
    } catch (error) {
      if (!isContention(error) || attempt >= MAX_TRANSACTION_ATTEMPTS) {
        throw error;
      }
    }
  }
};
