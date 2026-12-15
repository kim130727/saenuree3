SET LOCAL search_path = pg_catalog, public, ea, pg_temp;

CREATE OR REPLACE FUNCTION ea.visible(uid integer, doc bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM approvals_document d WHERE d.id=doc AND (
   d.created_by_id=uid OR EXISTS(SELECT FROM auth_user WHERE id=uid AND is_superuser)
   OR EXISTS(SELECT FROM approvals_documentline l WHERE l.document_id=doc AND l.user_id=uid)
   OR EXISTS(SELECT FROM approvals_attachment a WHERE a.document_id=doc AND a.uploaded_by_id=uid)))
$$;

CREATE OR REPLACE FUNCTION ea.queue(doc bigint) RETURNS SETOF public.approvals_documentline
LANGUAGE sql STABLE AS $$
 WITH waiting AS (SELECT * FROM approvals_documentline l WHERE document_id=doc
   AND role IN ('CONSULT','APPROVE') AND decision='PENDING')
 SELECT * FROM waiting WHERE role='CONSULT'
 UNION ALL
 (SELECT * FROM waiting WHERE role='APPROVE' AND NOT EXISTS(SELECT FROM waiting WHERE role='CONSULT')
   ORDER BY "order",id LIMIT 1)
$$;

CREATE OR REPLACE FUNCTION ea.list_docs(uid integer) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id DESC),'[]') FROM (
   SELECT d.id,d.title,d.content,d.status,d.created_by_id,d.current_line_order,d.created_at,d.updated_at,
     ea.name_of(d.created_by_id) AS created_by,
     d.status='IN_PROGRESS' AND EXISTS(SELECT FROM ea.queue(d.id) l WHERE l.user_id=uid) AS pending,
     d.status='COMPLETED' AND EXISTS(SELECT FROM approvals_documentline l
       WHERE l.document_id=d.id AND l.role='RECEIVE' AND l.user_id=uid) AS received,
     EXISTS(SELECT FROM approvals_attachment a WHERE a.document_id=d.id) AS attached
   FROM approvals_document d WHERE ea.visible(uid,d.id)
 ) q
$$;

CREATE OR REPLACE FUNCTION ea.detail(uid integer, doc bigint) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
 d approvals_document%ROWTYPE;
 root boolean;
BEGIN
 SELECT * INTO STRICT d FROM approvals_document WHERE id=doc FOR SHARE;
 IF NOT ea.visible(uid,doc) THEN RAISE insufficient_privilege; END IF;
 SELECT is_superuser INTO root FROM auth_user WHERE id=uid;
 IF d.status='COMPLETED' THEN
   UPDATE approvals_documentline SET decision='READ',acted_at=now()
    WHERE document_id=doc AND role='RECEIVE' AND user_id=uid AND decision='PENDING';
 END IF;
 RETURN to_jsonb(d)||jsonb_build_object(
  'created_by',ea.name_of(d.created_by_id),'rev',coalesce((SELECT rev FROM ea.revisions WHERE document=doc),0),
  'owner',root OR d.created_by_id=uid,
  'pending',d.status='IN_PROGRESS' AND EXISTS(SELECT FROM ea.queue(doc) q WHERE root OR q.user_id=uid),
  'lines',coalesce((SELECT jsonb_agg(to_jsonb(l)||jsonb_build_object('name',ea.name_of(l.user_id),
    'active',d.status='IN_PROGRESS' AND EXISTS(SELECT FROM ea.queue(doc) q WHERE q.id=l.id)) ORDER BY l."order",l.id)
    FROM approvals_documentline l WHERE l.document_id=doc),'[]'),
  'files',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'name',u.filename,'size',u.bytes) ORDER BY a.id)
    FROM approvals_attachment a JOIN ea.uploads u ON u.attachment=a.id WHERE a.document_id=doc),'[]'),
  'history',coalesce((SELECT jsonb_agg(jsonb_build_object('name',ea.name_of(h.actor),'action',h.action,
    'note',h.note,'stamp',h.stamp) ORDER BY h.id) FROM ea.history h WHERE h.document=doc),'[]'));
END $$;

CREATE OR REPLACE FUNCTION ea.change_doc(uid integer, op text, p jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
 doc bigint := (p->>'id')::bigint;
 d approvals_document%ROWTYPE;
 root boolean;
 own boolean;
 previous bigint;
 reqid uuid := (p->>'request_id')::uuid;
 step approvals_documentline%ROWTYPE;
 next_step integer;
 v integer;
 kind text;
 who integer;
 seq integer := 0;
 note_text text := coalesce(trim(p->>'comment'),'');
 fid uuid;
 newfile bigint;
 remove_id bigint;
 item ea.uploads%ROWTYPE;
BEGIN
 SELECT is_superuser INTO STRICT root FROM auth_user WHERE id=uid AND is_active;
 IF op IN ('draft','submit') THEN
   PERFORM pg_advisory_xact_lock(7284,uid);
   SELECT document INTO previous FROM ea.requests WHERE member=uid AND req=reqid;
   IF FOUND THEN RETURN jsonb_build_object('id',previous); END IF;
 END IF;
 IF doc IS NULL AND op IN ('draft','submit') THEN
   INSERT INTO approvals_document(title,content,status,current_line_order,created_at,updated_at,created_by_id)
     VALUES(p->>'title',p->>'content','DRAFT',1,now(),now(),uid) RETURNING * INTO d;
   doc := d.id;
 ELSE
   SELECT * INTO STRICT d FROM approvals_document WHERE id=doc FOR UPDATE;
   IF NOT ea.visible(uid,doc) THEN RAISE insufficient_privilege; END IF;
   SELECT rev INTO v FROM ea.revisions WHERE document=doc;
   IF coalesce(v,0) IS DISTINCT FROM (p->>'rev')::integer THEN
     RETURN '{"error":"다른 처리가 먼저 반영되었습니다. 문서를 새로고침하세요.","status":409}';
   END IF;
 END IF;
 own := root OR d.created_by_id=uid;
 IF op IN ('submit','draft') THEN
   IF NOT own OR d.status<>'DRAFT' THEN RAISE insufficient_privilege; END IF;
   DELETE FROM approvals_documentline WHERE document_id=doc;
   FOREACH kind IN ARRAY ARRAY['CONSULT','APPROVE','RECEIVE'] LOOP
     FOR who IN SELECT value::integer FROM jsonb_array_elements_text(p->kind) LOOP
       IF NOT ea.chair(who) OR NOT EXISTS(SELECT FROM auth_user WHERE id=who AND is_active) THEN
         RAISE EXCEPTION 'invalid chair' USING ERRCODE='P1001';
       END IF;
       seq := seq+1;
       INSERT INTO approvals_documentline(document_id,user_id,role,"order",decision,comment)
        VALUES(doc,who,kind,seq,'PENDING','');
     END LOOP;
   END LOOP;
   IF op='submit' AND NOT EXISTS(SELECT FROM approvals_documentline WHERE document_id=doc AND role='APPROVE')
     THEN RAISE EXCEPTION 'invalid chair' USING ERRCODE='P1001'; END IF;
   FOR remove_id IN SELECT value::bigint FROM jsonb_array_elements_text(p->'remove') LOOP
     DELETE FROM approvals_attachment WHERE id=remove_id AND document_id=doc;
   END LOOP;
   FOR fid IN SELECT value::uuid FROM jsonb_array_elements_text(p->'uploads') LOOP
     SELECT * INTO STRICT item FROM ea.uploads WHERE id=fid AND owner_id=uid AND attachment IS NULL FOR UPDATE;
     IF (SELECT coalesce(sum(length(payload)),0) FROM ea.parts WHERE upload=fid)<>item.bytes THEN
       RAISE EXCEPTION 'incomplete' USING ERRCODE='P1002';
     END IF;
     INSERT INTO approvals_attachment(file,created_at,document_id,uploaded_by_id)
       VALUES('ea/'||fid::text||'/'||right(item.filename,60),now(),doc,uid) RETURNING id INTO newfile;
     UPDATE ea.uploads SET attachment=newfile WHERE id=fid;
   END LOOP;
   UPDATE approvals_document SET title=p->>'title',content=p->>'content',
    status=CASE WHEN op='draft' THEN 'DRAFT' ELSE 'IN_PROGRESS' END,
    current_line_order=1,updated_at=now() WHERE id=doc;
   INSERT INTO ea.requests(member,req,document) VALUES(uid,reqid,doc);
 ELSIF op='withdraw' THEN
   IF NOT own OR d.status NOT IN ('IN_PROGRESS','SUBMITTED','REJECTED') THEN RAISE insufficient_privilege; END IF;
   UPDATE approvals_documentline SET decision='PENDING',comment='',acted_at=NULL WHERE document_id=doc;
   UPDATE approvals_document SET status='DRAFT',current_line_order=1,updated_at=now() WHERE id=doc;
 ELSIF op IN ('approve','reject') THEN
   IF d.status<>'IN_PROGRESS' THEN RAISE insufficient_privilege; END IF;
   SELECT * INTO step FROM ea.queue(doc) q WHERE q.user_id=uid OR root ORDER BY (q.user_id=uid) DESC,q."order" LIMIT 1;
   IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
   UPDATE approvals_documentline SET decision=CASE WHEN op='approve' THEN 'APPROVED' ELSE 'REJECTED' END,
     comment=note_text,acted_at=now() WHERE id=step.id;
   SELECT min(q."order") INTO next_step FROM ea.queue(doc) q;
   UPDATE approvals_document SET updated_at=now(),current_line_order=coalesce(next_step,step."order"),
     status=CASE WHEN op='reject' THEN 'REJECTED' WHEN next_step IS NULL THEN 'COMPLETED' ELSE 'IN_PROGRESS' END WHERE id=doc;
 ELSE RAISE insufficient_privilege;
 END IF;
 INSERT INTO ea.history(document,actor,action,note) VALUES(doc,uid,op,note_text);
 INSERT INTO ea.revisions(document,rev) VALUES(doc,1) ON CONFLICT(document) DO UPDATE SET rev=ea.revisions.rev+1;
 RETURN jsonb_build_object('id',doc);
END $$;
