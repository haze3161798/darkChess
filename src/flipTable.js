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
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -24, 0) });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = true;
  world.defaultContactMaterial.friction = 0.4;
  world.defaultContactMaterial.restitution = 0.5; // 彈性高一點，落地後多彈幾下

  const links = []; // 物理物體和畫面物件的對應

  // 地板（固定不動）
  const floor = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  floor.position.set(0, floorY, 0);
  world.addBody(floor);

  // 四面看不見的牆，讓棋子不會飛到畫面外太遠的地方
  const walls = [
    { x: 0, z: -13, turn: 0 },
    { x: 0, z: 11, turn: Math.PI },
    { x: -19, z: 0, turn: Math.PI / 2 },
    { x: 19, z: 0, turn: -Math.PI / 2 },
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
  tableBody.velocity.set(dir * 6, 17, rand(-2, 1));
  tableBody.angularVelocity.set(rand(-2.5, 2.5), rand(-2, 2), dir * 9);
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
    body.linearDamping = 0.05;
    // 像爆炸一樣從桌子中心往四面八方噴出去
    const angle = Math.atan2(body.position.z, body.position.x) + rand(-0.6, 0.6);
    const burst = rand(5, 13);
    body.velocity.set(Math.cos(angle) * burst, rand(12, 22), Math.sin(angle) * burst);
    body.angularVelocity.set(rand(-25, 25), rand(-25, 25), rand(-25, 25));
    world.addBody(body);
    links.push({ body, group: piece.group });
  }

  return {
    // 每一格畫面呼叫一次，推進物理並把結果套到畫面上
    step(dt) {
      world.step(1 / 60, dt, 3);
      for (const { body, group } of links) {
        // 用物理引擎算好的「兩步之間的平滑位置」，慢動作時畫面才不會一頓一頓
        group.position.copy(body.interpolatedPosition);
        group.quaternion.copy(body.interpolatedQuaternion);
      }
    },
  };
}
