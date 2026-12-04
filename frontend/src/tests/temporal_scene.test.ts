import { CelestialTransformState } from "../view/three/CelestialTransformState";
import { TimelineScrubPresentation } from "../application/TimelineScrubPresentation";
import { FocusTrackingController } from "../view/three/picking/FocusTrackingController";
import type { TemporalSceneState } from "../contracts/temporal_scene_contracts";
import { TemporalSceneCoordinator } from "../application/TemporalSceneCoordinator";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) passed++;
  else {
    failed++;
    console.error(`FAIL: ${message}`);
  }
}

function state(
  generationId: number,
  authority: "preview" | "authoritative",
  observerGeneration = 1,
): TemporalSceneState {
  return {
    generationId,
    simulationTime: "2026-09-02T12:00:00Z",
    observerGeneration,
    authority,
    solarSystem: {} as never,
    skyEnvironment: {} as never,
    lightingEnvironment: {} as never,
    astronomicalEvent: {} as never,
  } as TemporalSceneState;
}

const coordinator = new TemporalSceneCoordinator();
assert(coordinator.accept(state(5, "preview")), "a newer preview is accepted");
assert(!coordinator.accept(state(4, "authoritative")), "older science never rolls back a preview");
assert(
  coordinator.accept(state(5, "authoritative")),
  "science promotes the preview of the same generation",
);
assert(!coordinator.accept(state(5, "preview")), "preview cannot demote authoritative state");
assert(coordinator.accept(state(6, "preview")), "the next interactive generation advances");
assert(!coordinator.accept(state(5, "authoritative")), "late prior science remains stale");
assert(
  !coordinator.accept(state(6, "authoritative", 2)),
  "observer identity cannot change inside one temporal generation",
);

const scrub = new TimelineScrubPresentation();
const four = Date.parse("2026-12-21T04:00:00Z");
const twenty = Date.parse("2026-12-21T20:00:00Z");
scrub.begin();
assert(!scrub.accepts("authoritative"), "no s'aplica una efemèride anterior durant el gest");
assert(scrub.transitionMs(four, 0, 1) === 0, "la primera mostra substitueix l'estat anterior");
assert(scrub.transitionMs(twenty, 60, 1) === 0, "04:00 → 20:00 UTC no interpola pel camí curt");
assert(scrub.transitionMs(twenty + 30_000, 120, 1) === 40, "mostra propera i en el mateix sentit");
assert(scrub.transitionMs(twenty + 15_000, 180, 1) === 0, "un canvi de sentit no arrossega la transició anterior");
assert(scrub.transitionMs(twenty + 10_000, 200, 1) === 0, "un paquet seguit no reinicia una transició");
assert(scrub.transitionMs(twenty + 5_000, 260, 2) === 0, "un perfil d'observador nou no reutilitza la transició anterior");
scrub.finish();
assert(!scrub.accepts("preview"), "un paquet ràpid en trànsit no sobreescriu l'alliberament");
assert(scrub.accepts("authoritative"), "s'accepta l'estat definitiu");
scrub.authoritativeAccepted();
assert(scrub.accepts("authoritative"), "la reproducció normal es pot reprendre");

const stars = new CelestialTransformState();
const oldMatrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const newMatrix = [0, -1, 0, 1, 0, 0, 0, 0, 1];
stars.update(1, oldMatrix, 0, 0);
stars.update(2, newMatrix, 40, 100);
assert(stars.equatorialToThree.elements[0] === 1, "la interpolació curta comença a l'instant compartit");
assert(stars.update(2, newMatrix, 0, 110, true), "el marc definitiu pot tenir la mateixa generació");
assert(Math.abs(stars.equatorialToThree.elements[0]) < 1e-12, "el marc definitiu acaba la transició");
assert(!stars.update(1, oldMatrix, 0, 120, true), "el marc no torna a una generació anterior");

let animating = false;
let pose = { azimuthDeg: 0, altitudeDeg: 0, horizontalFovDeg: 60, rollDeg: 10 };
let azimuth = 50;
const follow = new FocusTrackingController({
  onUserInteraction() {},
  pose: () => pose,
  animateTo: () => { animating = true; },
  setTrackingState() {},
  isAnimating: () => animating,
  setPose: (next: typeof pose) => { pose = next; animating = false; },
} as never, {
  resolve: () => ({ azimuthDeg: azimuth, altitudeDeg: 20, fieldRotationDeg: 0 }),
} as never);
follow.startTracking({ kind: "solar_system", bodyId: "moon" });
assert(animating, "l'enquadrament del clic comença amb animació");
follow.finishSolarSystemAcquisition();
azimuth = 72;
follow.update();
assert(!animating && follow.getTrackingState() === "tracking" && pose.azimuthDeg === 72,
  "el gest cancel·la l'enquadrament antic però conserva el seguiment lunar");

console.log(`Temporal scene tests: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} temporal scene test(s) failed`);
