{
    const game = window.LinGame;
    const notify = game.notify.bind(game);
    const steps = /*steps*/[];
    game.notify = (what,first,second) => {
        notify(what,first,second);
        if (what !== 13) return;
        try {
            if (game.dispatch(-2,1)!==-3 || game.dispatch(-3)!==0 || game.dispatch(-4,2147483647)!==-3)
                throw Error("Unsafe Web bytecode policy");
            for (const step of steps) {
                const result=game.dispatch(...step.command);
                if (result < 0 || (step.value !== undefined && result !== step.value)) throw Error(JSON.stringify({step,result}));
                const view=JSON.parse(game.snapshot(step.kind || 0));
                for (const [index,expected] of Object.entries(step.view || {}))
                    if (view[index]!==expected) throw Error(JSON.stringify({step,index,actual:view[index]}));
            }
            game.dispatch(0);
            log("WASM_CONTRACT PASS "+steps.length);
        } catch (e) { log("WASM_CONTRACT FAIL "+e.message); }
    };
}
