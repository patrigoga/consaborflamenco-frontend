import { Component, OnInit, inject, signal, DestroyRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { JsonPipe } from '@angular/common';
import { forkJoin, finalize } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

interface Editorial {
 resumen: string; historia: string; imagenCabeceraUrl: string; imagenTarjetaUrl: string;
 imagenCabeceraCredito: string; imagenCabeceraLicencia: string; imagenTarjetaCredito: string;
 imagenTarjetaLicencia: string; publicado: boolean;
}
interface Tarea { id:number; categoria:string; estado:string; intentos:number; ultimo_error?:string; }
interface Hallazgo { id:number; categoria:string; estado:string; datos:unknown; fuente_url?:string; }
const vacio=():Editorial=>({resumen:'',historia:'',imagenCabeceraUrl:'',imagenTarjetaUrl:'',
 imagenCabeceraCredito:'',imagenCabeceraLicencia:'',imagenTarjetaCredito:'',imagenTarjetaLicencia:'',publicado:false});

@Component({
 selector:'adm-investigacion-municipal', standalone:true, imports:[FormsModule,RouterLink,JsonPipe],
 template:`
 <section class="panel">
  <a routerLink="/admin/municipios">← Catálogo de municipios</a>
  <h1>Investigación flamenca · {{nombre()}}</h1>
  <p>Gestiona contenido editorial, tareas y propuestas privadas. Encolar no ejecuta todavía el agente.</p>
  @if(error()){<p role="alert" class="error">{{error()}}</p>}
  @if(mensaje()){<p role="status">{{mensaje()}}</p>}
  <button type="button" (click)="cargar()" [disabled]="ocupado()">Actualizar datos</button>
  @if(listo()){
   <section>
    <h2>Contenido editorial</h2>
    <form (ngSubmit)="guardar()">
     <fieldset [disabled]="ocupado()">
      <label>Resumen <textarea name="resumen" [(ngModel)]="editorial.resumen" maxlength="600" rows="3"></textarea></label>
      <label>Historia flamenca <textarea name="historia" [(ngModel)]="editorial.historia" maxlength="50000" rows="10"></textarea></label>
      <div class="columnas">
       <div><h3>Imagen de cabecera</h3>
        <label>URL <input name="cabecera" [(ngModel)]="editorial.imagenCabeceraUrl" maxlength="1024"></label>
        <label>Crédito <input name="creditoCabecera" [(ngModel)]="editorial.imagenCabeceraCredito" maxlength="500"></label>
        <label>Licencia <input name="licenciaCabecera" [(ngModel)]="editorial.imagenCabeceraLicencia" maxlength="255"></label>
       </div>
       <div><h3>Imagen de tarjeta</h3>
        <label>URL <input name="tarjeta" [(ngModel)]="editorial.imagenTarjetaUrl" maxlength="1024"></label>
        <label>Crédito <input name="creditoTarjeta" [(ngModel)]="editorial.imagenTarjetaCredito" maxlength="500"></label>
        <label>Licencia <input name="licenciaTarjeta" [(ngModel)]="editorial.imagenTarjetaLicencia" maxlength="255"></label>
       </div>
      </div>
      <label class="inline"><input type="checkbox" name="publicado" [(ngModel)]="editorial.publicado"> Publicar contenido al guardar</label>
      <button type="submit">Guardar contenido</button>
     </fieldset>
    </form>
   </section>
   <section><h2>Tareas de investigación</h2>
    <div class="columnas">
    @for(c of categorias;track c){
     <article><strong>{{c}}</strong>
      @if(tarea(c);as t){<p>{{t.estado}} · Intentos: {{t.intentos}}</p>@if(t.ultimo_error){<p class="error">{{t.ultimo_error}}</p>}}
      @else{<p>Sin asignar</p><button type="button" [disabled]="ocupado()" (click)="encolar(c)">Encolar</button>}
     </article>
    }
    </div>
   </section>
   <section><h2>Hallazgos privados</h2>
    @for(h of hallazgos();track h.id){
     <article><strong>{{h.categoria}} · {{h.estado}}</strong>
      @if(h.fuente_url){<p class="fuente">Fuente: {{h.fuente_url}}</p>}
      <pre>{{h.datos | json}}</pre>
      @if(h.estado==='PENDIENTE'){
       <div class="acciones"><button type="button" [disabled]="ocupado()" (click)="revisar(h.id,'APROBADO')">Aprobar hallazgo</button>
       <button type="button" [disabled]="ocupado()" (click)="revisar(h.id,'RECHAZADO')">Rechazar</button></div>
      }
     </article>
    } @empty {<p>Sin hallazgos en esta página.</p>}
    <div class="acciones"><button type="button" [disabled]="ocupado() || offset===0" (click)="pagina(-100)">Anterior</button>
    <button type="button" [disabled]="ocupado() || hallazgos().length<100" (click)="pagina(100)">Siguiente</button></div>
   </section>
  }
 </section>`,
 styles:[`
 .panel{max-width:1100px;margin:auto;padding:24px}section section{border:1px solid #d5c6b0;background:#fff;border-radius:10px;padding:20px;margin-top:24px}
 fieldset{border:0;padding:0;min-width:0}label{display:grid;gap:6px;margin:12px 0;font-weight:600}
 input,textarea{font:inherit;padding:10px;border:1px solid #b4a38e;border-radius:5px;width:100%;box-sizing:border-box}
 .inline{display:flex;align-items:center}.inline input{width:auto}.columnas{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:15px}
 article{border:1px solid #d5c6b0;border-radius:7px;padding:14px;margin:10px 0;min-width:0}
 button{background:#d0a363;color:#21170d;border:0;border-radius:6px;padding:10px 14px;cursor:pointer}button:disabled{opacity:.5;cursor:default}
 .error{color:#ae2929}.fuente,pre{overflow-wrap:anywhere;white-space:pre-wrap}.acciones{display:flex;gap:10px;flex-wrap:wrap}
 `]
})
export class InvestigacionMunicipalAdminComponent implements OnInit {
 private readonly http=inject(HttpClient);
 private readonly route=inject(ActivatedRoute);
 private readonly destroy=inject(DestroyRef);
 private id=0;
 readonly nombre=signal('');
 readonly error=signal('');
 readonly mensaje=signal('');
 readonly ocupado=signal(false);
 readonly listo=signal(false);
 readonly tareas=signal<Tarea[]>([]);
 readonly hallazgos=signal<Hallazgo[]>([]);
 readonly categorias=['HISTORIA','ARTISTAS','ACADEMIAS','PENAS','EVENTOS','ESTABLECIMIENTOS','IMAGENES'];
 editorial=vacio();offset=0;
 private get base(){return '/api/v1/admin/territorio/municipios/'+this.id+'/investigacion';}
 ngOnInit(){this.id=Number(this.route.snapshot.paramMap.get('id'));if(!Number.isSafeInteger(this.id)||this.id<1){this.error.set('Municipio no válido.');return;}this.cargar();}
 tarea(c:string){return this.tareas().find(t=>t.categoria===c);}
 cargar(){
  if(!this.id||this.ocupado())return;
  this.ocupado.set(true);this.error.set('');this.listo.set(false);
  forkJoin({municipio:this.http.get<{nombre:string}>('/api/v1/territorio/municipios/'+this.id),
    contenido:this.http.get<Record<string,unknown>>(this.base+'/contenido'),
    tareas:this.http.get<Tarea[]>(this.base+'/tareas'),
    hallazgos:this.http.get<Hallazgo[]>(this.base+'/hallazgos',{params:{offset:this.offset}})})
   .pipe(takeUntilDestroyed(this.destroy),finalize(()=>this.ocupado.set(false))).subscribe({
    next:r=>{this.nombre.set(r.municipio.nombre);const c=r.contenido;const s=(k:string)=>typeof c[k]==='string'?c[k] as string:'';
      this.editorial={resumen:s('resumen'),historia:s('historia'),imagenCabeceraUrl:s('imagen_cabecera_url'),imagenTarjetaUrl:s('imagen_tarjeta_url'),
       imagenCabeceraCredito:s('imagen_cabecera_credito'),imagenCabeceraLicencia:s('imagen_cabecera_licencia'),
       imagenTarjetaCredito:s('imagen_tarjeta_credito'),imagenTarjetaLicencia:s('imagen_tarjeta_licencia'),publicado:c['publicado']===true||c['publicado']===1};
      this.tareas.set(r.tareas);this.hallazgos.set(r.hallazgos);this.listo.set(true);},
    error:()=>this.error.set('No se pudo cargar la investigación municipal.')});
 }
 guardar(){this.operar(this.http.put<void>(this.base+'/contenido',this.editorial),'Contenido guardado.');}
 encolar(categoria:string){this.operar(this.http.post<void>(this.base+'/tareas',{categoria}),'Tarea encolada.');}
 revisar(id:number,estado:string){this.operar(this.http.put<void>(this.base+'/hallazgos/'+id+'/revision',{estado}),'Revisión guardada.');}
 pagina(delta:number){if(this.ocupado())return;this.offset=Math.max(0,this.offset+delta);this.cargar();}
 private operar(req:import('rxjs').Observable<void>,mensaje:string){
  if(this.ocupado())return;this.ocupado.set(true);this.error.set('');this.mensaje.set('');
  req.pipe(takeUntilDestroyed(this.destroy),finalize(()=>this.ocupado.set(false))).subscribe({
   next:()=>{this.mensaje.set(mensaje);this.ocupado.set(false);this.cargar();},
   error:()=>this.error.set('No se pudo guardar el cambio. Revisa los datos y permisos.')});
 }
}
