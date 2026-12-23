// ============================================================
// flipTable.js：掀桌特效
// 用 cannon-es 物理引擎，讓桌子翻起來、棋子真的互相碰撞亂飛
// ============================================================

import * as CANNON from 'cannon-es';

function rand(min, max) {
  return min + Math.random() * (max - min);
}

// table：{ group, width, thickness, depth, legs: [{ x, y, z, hw, hh, hd }] }
// pieces：[{ group, radius, height }]
// floorY：地板的高度
export function createFlip({ table, pieces, floorY }) {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -28, 0) });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = true;
  world.defaultContactMaterial.friction = 0.4;
  world.defaultContactMaterial.restitution = 0.35;

  const links = []; // 物理物體和畫面物件的對應

  // 地板（固定不動）
  const floor = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  floor.position.set(0, floorY, 0);
  world.addBody(floor);

  // 四面看不見的牆，讓棋子不會飛到畫面外太遠的地方
  const walls = [
    { x: 0, z: -9, turn: 0 },
    { x: 0, z: 8, turn: Math.PI },
    { x: -14, z: 0, turn: Math.PI / 2 },
    { x: 14, z: 0, turn: -Math.PI / 2 },
  ];
  for (const wall of walls) {
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    body.quaternion.setFromEuler(0, wall.turn, 0);
    body.position.set(wall.x, 0, wall.z);
    world.addBody(body);
  }

  // 桌子：桌面加四支桌腳
  const tableBody = new CANNON.Body({ mass: 40 });
  tableBody.addShape(new CANNON.Box(new CANNON.Vec3(table.width / 2, table.thickness / 2, table.depth / 2)));
  for (const leg of table.legs) {
    tableBody.addShape(
      new CANNON.Box(new CANNON.Vec3(leg.hw, leg.hh, leg.hd)),
      new CANNON.Vec3(leg.x, leg.y, leg.z)
    );
  }
  tableBody.position.copy(table.group.position);
  tableBody.quaternion.copy(table.group.quaternion);
  // 隨機從左邊或右邊掀起來：棋子被甩向一側，桌子翻滾到另一側，才不會把棋子全蓋住
  const dir = Math.random() < 0.5 ? 1 : -1;
  tableBody.velocity.set(dir * 4.5, 9.5, 0);
  tableBody.angularVelocity.set(rand(-0.8, 0.8), rand(-0.6, 0.6), dir * 5.2);
  world.addBody(tableBody);
  links.push({ body: tableBody, group: table.group });

  // 每顆棋子：給隨機的拋飛速度和旋轉
  for (const piece of pieces) {
    const body = new CANNON.Body({
      mass: 0.4,
      shape: new CANNON.Cylinder(piece.radius, piece.radius, piece.height, 10),
      sleepSpeedLimit: 0.3,
      sleepTimeLimit: 0.6,
    });
    body.position.copy(piece.group.position);
    body.quaternion.copy(piece.group.quaternion);
    body.linearDamping = 0.08;
    body.velocity.set(rand(-6, 6), rand(8, 15), rand(-4, 4));
    body.angularVelocity.set(rand(-12, 12), rand(-12, 12), rand(-12, 12));
    world.addBody(body);
    links.push({ body, group: piece.group });
  }

  return {
    // 每一格畫面呼叫一次，推進物理並把結果套到畫面上
    step(dt) {
      world.step(1 / 60, dt, 3);
      for (const { body, group } of links) {
        group.position.copy(body.position);
        group.quaternion.copy(body.quaternion);
      }
    },
  };
}
