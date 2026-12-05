import contextlib, importlib.util, io, json, os, shutil, subprocess, sys, tempfile, threading, unittest, zipfile
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from email.message import Message
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'engine'))
import archive as A

CID='course-v1:DelftX+MoDS1x+3T2026'
HOME='https://learning.edx.org/course/'+CID+'/home'
class Fixture:
    def data(self,u):
        if u.endswith('/me'):return {'username':'fixture'}
        if '/outline/' in u:return {'handouts_html':'<a href="/assets/notes.pdf?sig=private">Notes</a>'}
        assert 'username=fixture' in u and '%2B' in u
        return {'root':'c','blocks':{'c':{'type':'course','children':['ch']},'ch':{'type':'chapter','display_name':'Week 1','children':['v','quiz','x']},'v':{'type':'video','display_name':'Intro & notes','student_view_url':'https://courses.edx.org/xblock/v'},'quiz':{'type':'problem'},'x':{'type':'html','student_view_url':'https://courses.edx.org/xblock/x'}}}
    def body(self,u):
        if u.endswith('/x'):return b'<p>Reading only</p>'
        return b'<a href="https://assets.example/intro.mp4?sig=private">Download video file</a><a href="/captions?format=srt">Download SubRip (.srt) file</a><a href="/assets/notes.pdf?sig=private">duplicate</a><video src="stream.m3u8"></video>'
    def open(self,u):
        raw=b'%PDF-1.4 sample' if 'notes' in u else (b'1\n00:00:00,000 --> 00:00:01,000\nHello' if 'captions' in u else b'video fixture')
        r=io.BytesIO(raw);r.headers=Message();r.headers['Content-Type']='application/octet-stream';r.headers['Content-Length']=str(len(raw));return r

class ArchiveTests(unittest.TestCase):
    def test_home(self):
        self.assertEqual(A.course_id(HOME),CID);self.assertEqual(A.course_id(HOME.replace('+','%2B')),CID)
        with self.assertRaises(ValueError): A.course_id('$ yt-dlp '+HOME)
    def test_discover_and_zip(self):
        s=Fixture();assets,miss=A.discover(s,CID)
        self.assertEqual([a['kind'] for a in assets],['handout','video','transcript'])
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'out.zip';v=A.archive(assets,miss,s,p,CID)
            with zipfile.ZipFile(p) as z:
                self.assertIsNone(z.testzip());self.assertEqual(len(v['files']),3);self.assertEqual(len(v['skipped']),2)
                self.assertEqual(z.read(v['files'][0]['file']),b'%PDF-1.4 sample')
                self.assertNotIn('sig=private',z.read('manifest.json').decode());self.assertIn('Intro &amp; notes',z.read('index.html').decode())
                self.assertTrue(v['files'][2]['file'].endswith('.srt'))
    def test_mid_download_failure_and_limit(self):
        with tempfile.TemporaryDirectory() as d:
            s=Fixture();items,skip=A.discover(s,CID);r=A.archive(items,skip,s,Path(d)/'o',CID,15)
            self.assertEqual(len(r['files']),1);self.assertTrue(any(x['reason']=='Archive size budget exceeded' for x in r['skipped']))
    def test_no_empty_or_overwritten_zip(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'out.zip'
            with patch.object(sys,'argv',['engine',HOME,'-o',str(p)]),patch.object(A,'Session',return_value=Fixture()),patch.object(A,'discover',return_value=([],[])):
                with self.assertRaisesRegex(ValueError,'No downloadable materials'): A.main()
            self.assertFalse(p.exists());p.write_bytes(b'original')
            with patch.object(sys,'argv',['engine',HOME,'-o',str(p)]):
                with self.assertRaisesRegex(ValueError,'already exists'): A.main()
            self.assertEqual(p.read_bytes(),b'original')
    def test_does_not_infer_playback_sources(self):
        self.assertFalse(list(A.assets('<video src="a.mp4"></video><a href="stream.m3u8">Watch</a>',HOME)))
    def test_manual_download_links(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"links.tsv";p.write_text("video\tLecture 1\thttps://cdn.example/1.mp4\n"*2)
            items=A.supplied_links(p);self.assertEqual(len(items),1);self.assertEqual(items[0]["ext"],".mp4")
            p.write_text("not-a-download")
            with self.assertRaisesRegex(ValueError,"line 1"): A.supplied_links(p)
    def test_scoped_cookie_jar(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'jar';p.write_text('# Netscape HTTP Cookie File\n.edx.org\tTRUE\t/\tTRUE\t2147483647\tsessionid\tedx-fixture\n.example.org\tTRUE\t/\tTRUE\t2147483647\tother\tunrelated\n')
            s=A.Session(cookiefile=str(p))
            proc=next(h for h in s.client.handlers if hasattr(h,'cookiejar'))
            for host,expected in [('courses.edx.org','sessionid=edx-fixture'),('cdn.example.org',None)]:
                req=A.R.Request('https://'+host+'/');proc.cookiejar.add_cookie_header(req);self.assertEqual(req.get_header('Cookie'),expected)
    @unittest.skipUnless(importlib.util.find_spec('yt_dlp') and shutil.which('ffmpeg'),'needs yt-dlp and ffmpeg')
    def test_real_ytdlp_on_local_video(self):
        from functools import partial
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/'fixture.mp4';subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=black:s=64x64:d=0.3','-c:v','mpeg4','-y',str(f)],check=True)
            with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=d)) as h:
                t=threading.Thread(target=h.serve_forever,daemon=True);t.start()
                try:
                    with patch.object(A,'url',side_effect=lambda x:x): r=A.video(f'http://127.0.0.1:{h.server_port}/fixture.mp4',Path(d)/'result.zip')
                    self.assertEqual(r['files'][0]['bytes'],f.stat().st_size)
                finally:h.shutdown();t.join()
if __name__=='__main__':unittest.main()
