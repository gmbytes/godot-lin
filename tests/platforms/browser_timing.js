// Test-only script inserted into the localhost HTML response. Never shipped with the game.
(() => {
  const actions = window.benchActions;
  const clock = {gpu:{}};
  const inputs = [];
  const gpu = WebGL2RenderingContext.prototype;
  const ms = () => Math.round(performance.now());
  const emit = sample => fetch("/__test", {method:"POST",body:JSON.stringify(sample)});
  for (const name of ["getParameter","getExtension","getSupportedExtensions","getShaderParameter",
      "getProgramParameter","linkProgram","compileShader","readPixels","finish","getError","getUniformLocation"]) {
    const fn=gpu[name];
    gpu[name]=function(...args) {
      const start=performance.now(), value=fn.apply(this,args);
      const rec=clock.gpu[name]||(clock.gpu[name]={calls:0,ms:0});
      rec.calls++;
      rec.ms=Math.round((rec.ms+performance.now()-start)*10)/10;
      return value;
    };
  }
  const original=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(kind,...args) {
    const web=kind.includes("webgl");
    if(web && !clock.context_start) clock.context_start=ms();
    const value=original.call(this,kind,...args);
    if(web) clock.context_end=ms();
    return value;
  };
  function input({key,code,keyCode}) {
    const canvas=document.getElementById("canvas");
    canvas.focus();
    for(const type of ["keydown","keyup"]) {
      canvas.dispatchEvent(new KeyboardEvent(type,{key,code,keyCode,which:keyCode,bubbles:true,cancelable:true}));
    }
  }
  window.markStartup=text=>{
    const msg=String(text);
    if(msg.startsWith("Godot Engine")) clock.engine=ms();
    if(msg.includes("OpenGL API")) clock.webgl=ms();
    if(msg.includes("LIN_GAME_READY")) clock.runtime=ms();
    if(msg.includes("_READY") && !msg.includes("LIN_GAME_")) clock.scene=ms();
    if(msg.includes("WEB_FAILURE")) return emit({msg});
    if (actions.some(item=>msg.includes(item.expect))) inputs.push({ms:ms(),msg});
    if (!msg.includes("LIN_GAME_DRAWN")) return;
    const sample={marks:JSON.parse(JSON.stringify(clock)),navigated_ms:ms(),msg};
    if (!actions.length) return emit(sample);
    for (const action of actions) setTimeout(()=>input(action), action.ms);
    setTimeout(()=>{
      sample.inputs=inputs;
      sample.play_gpu=clock.gpu;
      emit(sample);
    },actions[actions.length-1].ms+900);
  };
})();
