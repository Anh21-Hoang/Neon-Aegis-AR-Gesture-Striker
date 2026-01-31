
// Fix: Added THREE import to resolve namespace errors for Vector3, Color, and Group types
import * as THREE from 'three';

export enum GameStatus {
  LOADING = 'LOADING',
  CALIBRATING = 'CALIBRATING',
  READY = 'READY',
  ERROR = 'ERROR'
}

export interface Point {
  x: number;
  y: number;
  z: number;
}

export interface Target {
  id: string;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  isMystery: boolean;
  health: number;
  color: THREE.Color;
  mesh: THREE.Group;
  rotationSpeed: number;
}

export interface CombatText {
  id: string;
  text: string;
  x: number;
  y: number;
  life: number; // 0 to 1
  color: string;
}