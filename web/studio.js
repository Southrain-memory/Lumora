"use strict";
(() => {
const { byId: $, element: el, showView, expressionEntries, addIcon } = window.Lumora;
const setup = $("setup"), exercise = $("exercise"), scope = $("scope"), scene = $("scene");
const modes = {
    recall: ["主动回忆", "从中文意图想起英文说法", "quote"],
    transfer: ["语境迁移", "换个场景，尝试新的用法", "link"],
    free: ["自由表达", "围绕话题展开，练习自然调用", "talk"],
    contrast: ["表达辨析", "比较语气、语义和适用条件", "library"],
};
let activeMode;
let mode = "recall", pool = [], plan = [], step = 0, controller, answered = 0;

function button(text, action, cls = "secondary") {
    const b = el("button", text, cls);
    b.onclick = action;
    return b;
}
for (const [id,[name,desc,icon]] of Object.entries(modes)) {
    const b = button("", () => {
        mode = id;
        for (const item of $("modes").querySelectorAll(".practice-mode")) item.setAttribute("aria-pressed", String(b === item));
        filter();
    }, "practice-mode");
    b.append(el("strong",name), el("span",desc));
    addIcon(b,icon);
    b.dataset.mode = id;
    b.setAttribute("aria-pressed",String(id === mode));
    $("modes").append(b);
}

const levels=["","已收藏","能够识别","主动回忆","语境运用","自主表达"];
let states=[], skipped=new Set();
function recommend() {
    const row=states.find(r=>!skipped.has(r.id));
    const rec=$("recommend");
    rec.replaceChildren();
    if (!row) {
        if (states.length) rec.append(button("重新查看推荐",()=>{skipped.clear();recommend();filter();}));
        return;
    }
    const name=modes[row.mode][0];
    const use=button("采用推荐",()=>{
        scope.value="recommended";
        $("guidance").value="free";
        window.Lumora.syncGlassSelects?.forEach(sync => sync());
        document.querySelector('[data-mode="'+row.mode+'"]').click();
        filter();
    },"secondary");
    rec.append(el("span","推荐"+name+" · "+row.reason+"（"+(skipped.size+1)+"/"+states.length+"）"),use,
        button("换一条",()=>{skipped.add(row.id);recommend();filter();},"quiet"));
}
async function overview() {
    const data=await request("/api/studio",JSON.stringify({action:"overview"}));
    states=data.states;
    recommend();
    filter();
    const box=$("progress-list");
    box.replaceChildren();
    for (const row of states) {
        const detail=el("details");
        detail.append(el("summary",row.english+"  ·  Lv."+row.level+" "+levels[row.level]),
            el("p","练习 "+row.count+" 次 · 主动回忆成功 "+row.recalls+" 次 · 独立正确使用 "+row.independent+
                " 次 · 辅助练习 "+row.assisted+" 次 · 使用提示 "+row.hints+" 次"),
            el("p","最近练习 "+(row.last.slice(0,10)||"暂无")+" · 建议回顾 "+row.due),
            el("p","推荐"+modes[row.mode][0]+" · "+row.reason));
        for (const err of row.errors) detail.append(el("p",err.kind+" · "+err.detail,"issue"));
        box.append(detail);
    }
    if (!states.length) box.append(el("p","收藏表达后，这里会显示学习状态。"));
}
$("history-open").onclick=()=>{
    run({action:"history"},"读取训练历史…",({items})=>{
        setup.hidden=true;
        exercise.hidden=$("studio-home").hidden=false;
        exercise.replaceChildren(el("h2","训练历史"));
        if (!items.length) exercise.append(el("p","还没有提交过回答。"));
        for (const r of items) {
            const q=r.lesson;
            const detail=el("details");
            const label=q.mode==="guided"?"自由表达 · 有提示":modes[q.mode][0];
            detail.append(el("summary",r.completed.slice(0,16).replace("T"," ")+" · "+label+" · "+q.scene+" · "+q.targets.map(t=>t.english).join(" / ")));
            detail.addEventListener("toggle",()=>{
                if (!detail.open || detail.childElementCount>1) return;
                detail.append(el("p",q.task),el("small","提示 "+r.hints+" 次"+(r.revealed?" · 已看参考":"")));
                for (const o of q.options) detail.append(el("p",o.text+(o.saved?" · 已收藏":" · AI 补充")));
                detail.append(el("p","你的回答 · "+r.answer));
                feedback(detail,{...r,reference:q.reference,targets:q.targets.map(t=>t.english)},q,r.answer);
            });
            exercise.append(detail);
        }
        window.scrollTo(0,0);
    });
};

function filter() {
    $("guidance-kind").hidden=mode!=="free";
    $("contrast-kind").hidden=mode!=="contrast";
    const kind = scope.value;
    $("period").hidden = kind !== "range";
    $("manual").hidden = kind !== "manual";
    const today = new Date();
    const day = d => new Date(d - d.getTimezoneOffset()*60000).toISOString().slice(0,10);
    const start = new Date(today);
    start.setDate(today.getDate()-6);
    const picked = new Set(Array.from($("picks").querySelectorAll(":checked"), e=>e.value));
    const ranked = ["recommended","new","weak"].includes(kind);
    pool = (ranked ? states : expressionEntries()).filter(e => {
        if (kind === "recommended") return !skipped.has(e.id);
        if (kind === "new") return !e.count;
        if (kind === "weak") return e.level<=2;
        const date = e.created_at.slice(0,10);
        if (kind === "today") return date === day(today);
        if (kind === "recent") return date >= day(start) && date <= day(today);
        if (kind === "range") return !!$("from-day").value && date >= $("from-day").value && date <= $("to-day").value;
        if (kind === "manual") return picked.has(e.id);
        return true;
    });
    $("eligible").textContent = pool.length ? pool.length + " 条可练习" : "当前范围没有可练习的表达";
    $("begin").disabled = !pool.length;
}

function picks() {
    const box = $("picks");
    const selected = new Set(Array.from(box.querySelectorAll(":checked"), e=>e.value));
    box.replaceChildren();
    for (const e of expressionEntries()) {
        const label = el("label", e.english);
        const c = el("input");
        c.type="checkbox";
        c.value=e.id;
        c.checked=selected.has(e.id);
        label.prepend(c);
        label.dataset.search = (e.english+" "+e.notes.meaning).toLowerCase();
        box.append(label);
    }
    $("pick-search").value="";
}
$("pick-search").oninput = event => {
    for (const label of $("picks").children) label.hidden = !label.dataset.search.includes(event.target.value.trim().toLowerCase());
};
for (const id of ["scope","picks","from-day","to-day"]) $(id).onchange=filter;

function cancel() {
    controller?.abort();
    controller=null;
    $("waiting").hidden=$("practice-error").hidden=true;
    exercise.inert=setup.inert=false;
}
$("cancel-practice").onclick=cancel;
async function run(data, label, done) {
    if (controller) return;
    cancel();
    const job = controller = new AbortController();
    exercise.inert=setup.inert=true;
    $("waiting").hidden=false;
    $("waiting").firstElementChild.textContent=label;
    $("waiting").scrollIntoView({block:"nearest"});
    try {
        const response=await fetch("/api/studio", {method:"POST", headers:{"Content-Type":"application/json"},
            body:JSON.stringify(data), signal:job.signal});
        const result=await response.json();
        if (!response.ok) throw Error(result.error);
        if (controller!==job) return;
        cancel();
        done(result);
    } catch (e) {
        if (controller!==job) return;
        cancel();
        $("practice-error").hidden=false;
        $("practice-error").firstElementChild.textContent=e.message;
        $("practice-error").scrollIntoView({block:"nearest"});
        $("retry-practice").onclick=()=>run(data,label,done);
    }
}

function home() {
    cancel();
    exercise.replaceChildren();
    exercise.hidden=$("studio-home").hidden=true;
    setup.hidden=false;
    skipped.clear();
    overview().catch(e=>notify(e.message));
    picks();
    filter();
    window.scrollTo(0,0);
}
$("studio-home").onclick=home;
$("view-studio").onclick=()=>showView("studio");
window.Lumora.openStudio=()=>{
    if (!setup.hidden && !controller) home();
    else window.scrollTo(0,0);
};

$("begin").onclick=()=>{
    if (!$("quantity").reportValidity() || !$("quantity").value) return;
    const items=pool.slice();
    if (scope.value!=="recommended") for (let i=items.length-1;i>0;i--) {
        const j=Math.floor(Math.random()*(i+1));
        [items[i],items[j]]=[items[j],items[i]];
    }
    activeMode=mode==="free" ? $("guidance").value : mode;
    const width=mode==="free" ? Math.min(3,items.length) : 1;
    plan=Array.from({length:Number($("quantity").value)},(_,i)=>
        Array.from({length:width},(_,j)=>items[(i*width+j)%items.length].id));
    step=answered=0;
    generate();
};

function generate() {
    run({action:"question",mode:activeMode,scene:scene.value,format:$("format").value,ids:plan[step]}, "正在根据收藏出题…", q=>{
        q.mode=activeMode;
        setup.hidden=true;
        exercise.hidden=$("studio-home").hidden=false;
        const info=el("div",modes[mode][0]+"  /  "+scene.value+"   ·   "+(step+1)+" / "+plan.length,"meta");
        const task=el("h2",q.task);
        const input=el("textarea");
        input.rows=5;
        input.maxLength=5000;
        const options=el("div");
        if (activeMode==="guided") options.append(el("p","可选语块，按需使用即可","meta"));
        if (q.options.length) {
            for (const item of q.options) {
                const choice = button("",()=>{
                    input.value=item.text+" "+input.value;
                    input.focus();
                },"option");
                choice.append(el("span",item.text),el("small",item.saved?"已收藏":"AI 补充"));
                options.append(choice);
            }
        }
        input.placeholder="用自己的话写下英文回答…";
        if (mode==="contrast") input.placeholder="可点击上方表达插入，补充你的理由或例句…";
        input.setAttribute("aria-label","你的回答");
        const help=el("div","","guidance");
        const controls=el("div","","bar");
        const hint=button("提示 1/2",()=>run({action:"hint",id:q.id},"读取提示…",r=>{
            help.replaceChildren(...r.hints.map(t=>el("p",t)));
            hint.textContent="提示 2/2";
            hint.disabled=r.hints.length===2;
        }));
        const reveal=button("查看参考",()=>run({action:"reveal",id:q.id},"读取参考…",r=>{
            help.replaceChildren(el("strong",r.targets.join(" · ")),el("p",r.reference),el("small","已查看参考，本题将记为辅助练习。"));
            hint.disabled=reveal.disabled=true;
        }),"quiet");
        const submit=button("提交回答",()=>{
            if (!input.value.trim()) return input.focus();
            const answer=input.value;
            run({action:"grade",id:q.id,answer},"正在分析语义和用法…",r=>{
                input.value=answer;
                input.readOnly=true;
                options.inert=true;
                controls.remove();
                help.remove();
                answered++;
                feedback(exercise,r,q,answer);
                exercise.append(button(step+1===plan.length?"完成训练":"下一题",next,"primary"));
                input.scrollIntoView({block:"start"});
            });
        },"primary");
        input.oninput=()=>{$("practice-error").hidden=true;};
        hint.hidden=mode==="free";
        if (activeMode==="free") reveal.hidden=true;
        controls.append(hint,reveal,button("跳过",next,"quiet"),submit);
        exercise.replaceChildren(info,task,options,help,input,controls);
        window.scrollTo(0,0);
        input.focus({preventScroll:true});
    });
}

function next() {
    cancel();
    if (++step===plan.length) {
        exercise.replaceChildren(el("h2","本轮完成"),el("p","已作答 "+answered+" 题，跳过 "+(plan.length-answered)+" 题。"),button("返回工作台",home,"primary"));
    } else {
        exercise.replaceChildren(button("生成第 "+(step+1)+" 题",generate));
        generate();
    }
    window.scrollTo(0,0);
}

document.addEventListener("library-updated",()=>{
    for (const b of exercise.querySelectorAll("[data-save-expression]")) {
        b.disabled=savedExpression(b.dataset.saveExpression);
        b.textContent=b.disabled?"已收藏":"收藏";
    }
    if (!$("studio-view").hidden && !setup.hidden) home();
});

function feedback(box,r,q,answer) {
    const f=r.report;
    const panel=el("div","","review");
    panel.append(el("div", "语义"+f.semantic+"  ·  表达"+f.natural+"  ·  "+(r.assisted?"有提示":"独立作答"),"meta"));
    r.targets.forEach((t,i)=>{
        const e=f.evidence[i];
        const recalled = e.use==="正确使用" ? "成功回忆" : e.use==="未使用" ? "未回忆出目标" : "部分回忆";
        const recall=q.mode==="recall" && !r.assisted ? recalled+" · " : "";
        panel.append(el("strong",t+" · "+recall+e.use));
        if (e.use!=="未使用") panel.append(el("small","作答依据 · "+e.quote));
    });
    panel.append(el("p",f.feedback));
    for (const e of f.errors) panel.append(el("p", e.kind+" · "+e.detail,"issue"));
    if (answer!==f.alternative) panel.append(el("p","保留原意的说法 · "+f.alternative));
    panel.append(el("p","参考回答 · "+r.reference));
    const labels={grammar:"语法",collocation:"搭配",chunks:"语块",syntax:"句法",logic:"连贯性"};
    for (const [key,text] of Object.entries(f.writing||{})) panel.append(el("p",labels[key]+" · "+text));
    const extras=[...f.extras];
    for (const o of q.options||[]) if (!o.saved) extras.push({english:o.text,meaning:"",usage:r.reference});
    for (const item of extras) {
        const line=el("div","","bar");
        const save=button("收藏",()=>{
            openEditor();
            form.elements.english.value=item.english;
            form.elements.meaning.value=item.meaning;
            form.elements.usage.value=item.usage;
        });
        save.disabled=savedExpression(item.english);
        save.dataset.saveExpression=item.english;
        if (save.disabled) save.textContent="已收藏";
        line.append(el("span",item.english+"  "+item.meaning),save);
        panel.append(line);
    }
    const ask=el("input");
    ask.placeholder="想追问哪一点？";
    ask.setAttribute("aria-label","追问反馈");
    const row=el("div","","bar");
    row.append(ask,button("去 AI 学习追问",()=>{
        if (!ask.value.trim()) return ask.focus();
        window.Lumora.askCoach("训练题："+q.task+"\n我的回答："+answer+"\n参考："+r.reference+
            "\n反馈："+[f.feedback,...f.errors.map(e=>e.detail),...Object.values(f.writing||{})].join("\n")+"\n我的问题："+ask.value);
    }));
    panel.append(row);
    box.append(panel);
}
})();
