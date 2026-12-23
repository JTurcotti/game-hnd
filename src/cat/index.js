// src/cat/index.js -- OWNER D4 facade (Cat body, locomotion, player controller, camera). Interface: docs/SPEC-systems.md "D4 Cat".
// body.js: skinned procedural cat with fur shells, eyes, whiskers, LOD; pose.js: postures, gait, foot IK, tail, ears;
// rig.js: bones and lofted geometry; coat.js: coat shader from the CoatDescriptor; materials.js: skin/fur/eye shaders;
// locomotion.js: movement, jump/climb/pounce; control.js: player controller and camera.
export { GAIT_SPEED, createLocomotion } from './locomotion.js';
export { createCatBodies } from './body.js';
export { createPlayerController, createCameraRig } from './control.js';
