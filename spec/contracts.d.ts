// V2 design contracts. Not an implementation. SI units unless specified.
export type V3 = readonly [number, number, number]
export type Quat = readonly [number, number, number, number] // x y z w
export type World = 'earth' | 'aurora'
export type JobKind = 'pax' | 'freight' | 'survey' | 'control' | 'light' | 'assist'
export type AircraftId = 'hani12' | 'maru40' | 'lumenS' | 'vectorF' | 'atlasB' | 'griffinC'
export type Assignment = {kind:'rental'} | {kind:'owned', airframeId:string}
export interface Pilot {id:string; revision:number; credits:number; xp:number; reputation:number; airportId:string; hangarId:string|null}
export interface Hangar {id:string; pilotId:string; airportId:string; capacity:3}
export interface Airframe {id:string; spec:AircraftId; pilotId:string; hangarId:string; airportId:string; purchaseCR:number; fuelKg:number; operatingSeconds:number; service:'ready'|'due'|'busy'}
export interface Leg {id:string; from:string; to:string; baseCR:number; xp:number; rep:number; goalIds:readonly string[]; dueSimSec:number|null}
export interface Contract {
 id:string; pilotId:string; world:World; kind:JobKind; aircraft:AircraftId; assignment:Assignment
 termsVersion:number; legs:readonly Leg[]; activeIndex:number; weatherId:string
 status:'offered'|'accepted'|'flying'|'pending'|'between'|'settled'|'failed'|'cancelled'
}
export interface Receipt {
 key: readonly [pilotId:string,contractId:string,legId:string]
 baseCR:number; qualityCR:number; ownedCR:number; xp:number; reputation:number
 balanceAfterCR:number; revision:number; tick:number
}
export interface WeatherSample {
 id:string; source:'fixed'|'online'|'estimated'; validUtcMs:number; seed:number
 windEnuMps:V3; visibilityM:number; cloudCover01:number; precipitation:'none'|'rain'|'snow'
}
export interface Controls {
 sessionId:string; seq:number; tick:number; pitch:number; roll:number; yaw:number; throttle01:number
 brake01:number; flap01:number; gearDown:boolean; trim:number; edges:readonly string[]
}
export type Location =
 | {world:'earth'; ecefM:V3; originEcefM:V3}
 | {world:'aurora'; sceneId:string; localM:V3}
export interface Frame {
 sessionId:string; tick:number; simUtcMs:number; position:Location; qBodyToLocal:Quat
 velocityLocalMps:V3; angularBodyRadps:V3; massKg:number; fuelKg:number
 onGround:boolean; gear01:number; flap01:number; acknowledgedSeq:number
}
export type Session =
 | {mode:'free'; id:string; airframeId:string; contractId:null}
 | {mode:'career'; id:string; contractId:string; legId:string}
export type FlightEvent =
 | {type:'goal'; id:string; tick:number; goalId:string}
 | {type:'groundMissing'; id:string; tick:number; tileId:string}
 | {type:'arrived'; id:string; tick:number; airportId:string; quality:boolean}
 | {type:'failed'; id:string; tick:number; reason:string}
