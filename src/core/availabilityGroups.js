// Une seule classification des réponses, avec liste des répondants hors effectif.
function classify(expected,yes,no){
    const roster=new Set(expected),a=new Set(yes),b=new Set(no);
    const out={yes:[],no:[],conflicting:[],missing:[],outside:[],expectedYes:[],expectedNo:[],expectedConflicting:[]};
    for(const id of new Set([...a,...b])){
        const group=a.has(id)&&b.has(id)?'conflicting':a.has(id)?'yes':'no';
        out[group].push(id);
        if(!roster.has(id))out.outside.push(id);
        else out['expected'+group[0].toUpperCase()+group.slice(1)].push(id);
    }
    for(const id of roster)if(!a.has(id)&&!b.has(id))out.missing.push(id);
    return out;
}
module.exports={classify};
