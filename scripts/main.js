// Missing Items Icon: shows which items a stopped construction waits for. MIT License.

if(Vars.headless) return;  // a dedicated server has no screen and no player

const ConstructBuild = Packages.mindustry.world.blocks.ConstructBlock.ConstructBuild;

const CHECK_EVERY = 15;  // ticks between checks
const HOLD = 60;         // ticks an icon stays, so it doesn't flicker when items trickle in
const MAX_PLANS = 300;   // plans looked at per builder

const leftField = ConstructBuild.__javaObject__.getDeclaredField("itemsLeft");
leftField.setAccessible(true);

let waiting = {};  // tile position -> {x, y, size, items, until}
let timer = 0;

// Two traps in the game's script engine: a const inside a loop keeps its first value (so use
// let there), and where a field and a method share a name (team, plans), only the field works.

// Same rules as the game: an item stops the work when the core has none of it left,
// or, at the very end, less than what is still owed. A plan further back in the queue
// is also passed over while the core has fewer than 15.
function missingItems(plan, build, core, isCurrent){
    const cost = Vars.state.rules.buildCostMultiplier;
    const reqs = plan.block.requirements;
    const left = build == null ? null : leftField.get(build);
    const found = [];

    for(let i = 0; i < reqs.length; i++){
        let need = Math.round(reqs[i].amount * cost);
        if(need <= 0) continue;
        let owed = left != null && left.length == reqs.length ? left[i] : need;
        if(owed <= 0) continue;

        let have = core.items.get(reqs[i].item);
        let finishing = build != null && build.progress >= 1 && have < owed;
        let passedOver = !isCurrent && have < Math.min(reqs[i].amount, 15);
        if(have <= 0 || finishing || passedOver) found.push(reqs[i].item);
    }
    return found;
}

function checkBuilder(unit, core){
    const plans = unit.plans;
    if(plans == null || plans.size == 0) return;
    const current = unit.buildPlan();
    const count = Math.min(plans.size, MAX_PLANS);

    for(let i = 0; i < count; i++){
        let plan = plans.get(i);
        if(plan.breaking || plan.block == null) continue;
        let tile = plan.tile();
        if(tile == null) continue;

        let build = tile.build instanceof ConstructBuild && tile.build.current == plan.block ? tile.build : null;
        let isCurrent = plan == current;
        // Untouched plans further back are just waiting for their turn.
        if(build == null && (!isCurrent || plan.isRotation(unit.team) || plan.isDerelictRepair())) continue;

        let items = missingItems(plan, build, core, isCurrent);
        if(items.length == 0) continue;
        waiting[tile.pos()] = {
            x: plan.drawx(), y: plan.drawy(), size: plan.block.size, items: items, until: Time.time + HOLD,
            was: tile.build  // an upgrade that cannot start still has the old block here
        };
    }
}

function check(){
    const team = Vars.player.team();
    const core = team.core();
    if(core == null || Vars.state.rules.infiniteResources || team.rules().infiniteResources){
        waiting = {};
        return;
    }
    Groups.unit.each(u => u.team == team && u.canBuild() && u.updateBuilding, u => checkBuilder(u, core));
}

Events.run(Trigger.update, () => {
    if(!Vars.state.isGame()){
        waiting = {};
        return;
    }
    if(Vars.state.isPaused()) return;
    timer += Time.delta;
    if(timer < CHECK_EVERY) return;
    timer = 0;
    check();
});

Events.run(Trigger.draw, () => {
    Draw.z(Layer.overlayUI);

    for(let pos in waiting){
        let w = waiting[pos];
        let tile = Vars.world.tile(Number(pos));
        // Finished, cancelled or destroyed: nothing is waiting here any more.
        if(Time.time > w.until || (tile != null && tile.build != null && tile.build != w.was && !(tile.build instanceof ConstructBuild))){
            delete waiting[pos];
            continue;
        }
        let n = w.items.length;
        let icon = Math.min(7, w.size * 8 / n);
        let alpha = 0.65 + Mathf.absin(Time.globalTime, 10, 0.35);

        for(let i = 0; i < n; i++){
            let x = w.x + (i - (n - 1) / 2) * icon;
            Draw.color(Color.black, 0.6 * alpha);
            Fill.circle(x, w.y, icon * 0.62);
            Lines.stroke(0.8);
            Draw.color(Pal.remove, alpha);
            Lines.circle(x, w.y, icon * 0.62);
            Draw.color(Color.white, alpha);
            Draw.rect(w.items[i].fullIcon, x, w.y, icon * 0.8, icon * 0.8);
        }
    }
    Draw.reset();
});
